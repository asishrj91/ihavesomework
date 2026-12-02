import JSZip from 'jszip';
import { ArchiveEntry } from './types';
import {
  concatenate,
  crc32,
  decode,
  MAX_ARCHIVE_BYTES,
  MAX_CONTENT_BYTES,
  MAX_ENTRIES,
  safePath,
  validateEntries
} from './shared';

interface ZipRecord {
  path: string;
  directory: boolean;
  size: number;
  crc: number;
}

// Inspect the central directory before JSZip can normalize or overwrite names.
// ZIP64/multipart/encrypted archives are outside this small-file tool's scope.
function inspectZip(bytes: Uint8Array): ZipRecord[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  let end = -1;
  for (
    let pos = bytes.length - 22;
    pos >= Math.max(0, bytes.length - 65557);
    pos--
  ) {
    if (u32(pos) === 0x06054b50 && pos + 22 + u16(pos + 20) === bytes.length) {
      end = pos;
      break;
    }
  }
  if (end < 0) throw new Error('Invalid or truncated ZIP archive.');
  const count = u16(end + 10);
  const size = u32(end + 12);
  const start = u32(end + 16);
  if (count === 0xffff || start === 0xffffffff || size === 0xffffffff)
    throw new Error('ZIP64 archives are not supported.');
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count)
    throw new Error('Multi-part ZIP archives are not supported.');
  if (count > MAX_ENTRIES)
    throw new Error('Use an archive with at most 2,000 entries.');
  if (start + size !== end)
    throw new Error('ZIP directory is damaged or uses unsupported extensions.');
  const records: ZipRecord[] = [];
  const paths = new Set<string>();
  let pos = start;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50)
      throw new Error('Invalid ZIP directory entry.');
    const flags = u16(pos + 8);
    const method = u16(pos + 10);
    const compressed = u32(pos + 20);
    const uncompressed = u32(pos + 24);
    const nameLength = u16(pos + 28);
    const extraLength = u16(pos + 30);
    const next = pos + 46 + nameLength + extraLength + u16(pos + 32);
    const local = u32(pos + 42);
    if (flags & (1 | 64))
      throw new Error('Password-protected ZIP archives are not supported.');
    if (method !== 0 && method !== 8)
      throw new Error('Only stored or Deflate ZIP compression is supported.');
    if (
      u16(pos + 34) ||
      compressed === 0xffffffff ||
      uncompressed === 0xffffffff ||
      local === 0xffffffff
    )
      throw new Error('ZIP64 and multi-part archives are not supported.');
    if (next > end || local + 30 > start || u32(local) !== 0x04034b50)
      throw new Error('ZIP file headers are damaged.');
    if (
      u16(local + 6) !== flags ||
      u16(local + 8) !== method ||
      local + 30 + u16(local + 26) + u16(local + 28) + compressed > start
    )
      throw new Error('ZIP file data is truncated or inconsistent.');
    const rawName = bytes.subarray(pos + 46, pos + 46 + nameLength);
    let name = decode(rawName);
    let extra = pos + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra < extraEnd) {
      if (extra + 4 > extraEnd) throw new Error('Invalid ZIP extra field.');
      const kind = u16(extra);
      const length = u16(extra + 2);
      if (extra + 4 + length > extraEnd)
        throw new Error('Truncated ZIP extra field.');
      if (kind === 1) throw new Error('ZIP64 archives are not supported.');
      if (
        kind === 0x7075 &&
        !(flags & 0x800) &&
        length >= 5 &&
        bytes[extra + 4] === 1 &&
        u32(extra + 5) === crc32(rawName)
      )
        name = decode(bytes.subarray(extra + 9, extra + 4 + length));
      extra += 4 + length;
    }
    const attrs = u32(pos + 38);
    const unixType = (attrs >>> 16) & 0xf000;
    if (
      u16(pos + 4) >>> 8 === 3 &&
      unixType &&
      unixType !== 0x8000 &&
      unixType !== 0x4000
    )
      throw new Error(
        'This ZIP contains links or special files. Only regular files and folders are supported.'
      );
    const directory =
      name.endsWith('/') || !!(attrs & 16) || unixType === 0x4000;
    const path = safePath(name, directory);
    const key = path.replace(/\/$/, '');
    if (paths.has(key)) throw new Error(`Duplicate archive path: ${key}`);
    paths.add(key);
    if (directory && uncompressed)
      throw new Error('A ZIP directory contains file data.');
    total += uncompressed;
    if (total > MAX_CONTENT_BYTES)
      throw new Error('Extracted contents exceed the 100 MiB limit.');
    records.push({ path, directory, size: uncompressed, crc: u32(pos + 16) });
    pos = next;
  }
  if (pos !== end) throw new Error('ZIP directory entry count does not match.');
  return records;
}

// internalStream is a documented JSZip API missing from its ZipObject typings.
type StreamableEntry = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
};

function collect(
  stream: JSZip.JSZipStreamHelper<Uint8Array>,
  limit: number
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    let failed = false;
    stream
      .on('data', (chunk) => {
        if (failed) return;
        length += chunk.length;
        if (length > limit) {
          failed = true;
          stream.pause();
          chunks.length = 0;
          reject(
            new Error(
              'Archive data exceeds its declared size or the output limit.'
            )
          );
          return;
        }
        chunks.push(chunk);
      })
      .on('error', reject)
      .on('end', () => {
        if (!failed) resolve(concatenate(chunks, length));
      })
      .resume();
  });
}

export async function readZip(
  bytes: Uint8Array,
  progress: (message: string) => void
): Promise<ArchiveEntry[]> {
  const records = inspectZip(bytes);
  const metadata = new Map(records.map((record) => [record.path, record]));
  const zip = await JSZip.loadAsync(bytes, {
    createFolders: false,
    // CRC is checked below after bounded decompression, not eagerly by JSZip.
    checkCRC32: false,
    decodeFileName: (value) => decode(new Uint8Array(value as Uint8Array))
  });
  const files = Object.values(zip.files);
  if (files.length !== records.length)
    throw new Error('The ZIP contains conflicting file names.');
  const entries: ArchiveEntry[] = [];
  for (const file of files) {
    const path = safePath(file.unsafeOriginalName || file.name, file.dir);
    const record = metadata.get(path);
    if (!record || record.directory !== file.dir)
      throw new Error('ZIP file names or directory metadata are inconsistent.');
    progress(`Reading entry ${entries.length + 1} of ${files.length}…`);
    const data = await collect(
      (file as StreamableEntry).internalStream('uint8array'),
      record.size
    );
    if (data.length !== record.size || crc32(data) !== record.crc)
      throw new Error(
        `ZIP integrity check failed for ${path}. The archive may be damaged.`
      );
    entries.push({ path, directory: file.dir, data, modified: file.date });
  }
  validateEntries(entries);
  return entries;
}

export async function writeZip(
  entries: ArchiveEntry[],
  progress: (message: string) => void
): Promise<Uint8Array> {
  validateEntries(entries);
  const zip = new JSZip();
  for (const entry of entries) {
    const date = new Date(
      Math.max(
        Date.UTC(1980, 0, 1),
        Math.min(Date.UTC(2107, 11, 31), entry.modified.getTime() || 0)
      )
    );
    zip.file(entry.path, entry.data, {
      dir: entry.directory,
      date,
      createFolders: false
    });
  }
  const stream = zip.generateInternalStream({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    streamFiles: true
  });
  let lastPercent = -1;
  stream.on('data', (_chunk, metadata) => {
    const percent = Math.floor(metadata.percent);
    if (percent !== lastPercent) {
      progress(`Creating ZIP… ${percent}%`);
      lastPercent = percent;
    }
  });
  return collect(stream, MAX_ARCHIVE_BYTES);
}
