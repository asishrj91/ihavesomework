import {
  ArchiveEntry,
  ArchiveFormat,
  ArchiveMode,
  ArchiveSummary,
  ExportFormat
} from './types';
import {
  concatenate,
  MAX_ARCHIVE_BYTES,
  MAX_INPUT_BYTES,
  outputBasename
} from './shared';
import { readTar, writeTar } from './tar';
import { readZip, writeZip } from './zip';

export interface OpenArchive {
  entries: ArchiveEntry[];
  summary: ArchiveSummary;
  name: string;
  originalTar?: Uint8Array;
}

export async function gzip(
  bytes: Uint8Array,
  decompress = false
): Promise<Uint8Array> {
  if (
    typeof CompressionStream === 'undefined' ||
    typeof DecompressionStream === 'undefined'
  )
    throw new Error(
      'GZIP is unavailable in this browser. Use a current browser or choose ZIP/TAR.'
    );
  const transform = decompress
    ? new DecompressionStream('gzip')
    : new CompressionStream('gzip');
  const reader = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(transform)
    .getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_ARCHIVE_BYTES) {
        await reader.cancel();
        throw new Error('The expanded archive exceeds the 110 MiB limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concatenate(chunks, length);
}

export async function openArchive(
  bytes: Uint8Array,
  name: string,
  mode: ArchiveMode,
  progress: (message: string) => void = () => {}
): Promise<OpenArchive> {
  if (bytes.length > MAX_INPUT_BYTES)
    throw new Error('Choose an archive no larger than 50 MiB.');
  if (!bytes.length)
    throw new Error(
      'This file is empty. Choose a ZIP, TAR, or TAR.GZ archive.'
    );
  let format: ArchiveFormat = 'tar';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && [3, 5, 7].includes(bytes[2]))
    format = 'zip';
  else if (bytes[0] === 0x1f && bytes[1] === 0x8b) format = 'tar.gz';
  if (mode === 'zip-tar' && format !== 'zip')
    throw new Error('ZIP → TAR needs a ZIP archive.');
  if ((mode === 'tar-zip' || mode === 'tar-gz') && format !== 'tar')
    throw new Error(
      'This conversion needs an uncompressed TAR file. Use Extract for TAR.GZ files.'
    );
  progress('Checking archive contents…');
  let originalTar: Uint8Array | undefined;
  let entries: ArchiveEntry[];
  if (format === 'zip') entries = await readZip(bytes, progress);
  else {
    if (format === 'tar.gz') progress('Decompressing GZIP…');
    originalTar = format === 'tar.gz' ? await gzip(bytes, true) : bytes;
    entries = readTar(originalTar);
  }
  return {
    entries,
    name: outputBasename(name),
    originalTar,
    summary: {
      format,
      entries: entries.map((entry) => ({
        path: entry.path,
        directory: entry.directory,
        size: entry.data.length
      })),
      totalBytes: entries.reduce((total, entry) => total + entry.data.length, 0)
    }
  };
}

export async function exportArchive(
  archive: OpenArchive,
  format: ExportFormat,
  progress: (message: string) => void = () => {}
): Promise<{ blob: Blob; filename: string }> {
  progress(`Creating ${format.toUpperCase()}…`);
  let bytes: Uint8Array;
  if (format === 'zip') bytes = await writeZip(archive.entries, progress);
  else {
    bytes = archive.originalTar || writeTar(archive.entries);
    if (format === 'tar.gz') bytes = await gzip(bytes);
  }
  return {
    blob: new Blob([new Uint8Array(bytes)], {
      type:
        format === 'zip'
          ? 'application/zip'
          : format === 'tar'
            ? 'application/x-tar'
            : 'application/gzip'
    }),
    filename: `${archive.name}.${format}`
  };
}
