import { ArchiveEntry } from './types';

export const MAX_INPUT_BYTES = 50 * 1024 * 1024;
export const MAX_CONTENT_BYTES = 100 * 1024 * 1024;
export const MAX_ARCHIVE_BYTES = 110 * 1024 * 1024;
export const MAX_ENTRIES = 2000;
export const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function decode(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error('Archive file names must use UTF-8 text.');
  }
}

export function safePath(value: string, directory = false): string {
  if (/^[\\/]|^[a-z]:/i.test(value) || /[\\\x00-\x1f\x7f]/.test(value))
    throw new Error('The archive contains an unsafe or unsupported file path.');
  const parts = value.split('/');
  if (parts.includes('..'))
    throw new Error('The archive contains an unsafe parent-directory path.');
  const path = parts.filter((part) => part !== '' && part !== '.').join('/');
  if (!path || encoder.encode(path).length > 1024)
    throw new Error('An archive path is empty or longer than 1,024 bytes.');
  // Keep downloads portable and prevent Windows device/alternate-stream paths.
  if (
    path
      .split('/')
      .some(
        (part) =>
          /[<>:"|?*]/.test(part) ||
          /[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
      )
  )
    throw new Error(
      `Unsupported file name: ${path}. Rename it before archiving.`
    );
  return directory ? path + '/' : path;
}

export function validateEntries(entries: ArchiveEntry[]): void {
  if (entries.length > MAX_ENTRIES)
    throw new Error('Use an archive with at most 2,000 entries.');
  let total = 0;
  const paths = new Map<string, boolean>();
  for (const entry of entries) {
    const normalized = safePath(entry.path, entry.directory);
    if (normalized !== entry.path)
      throw new Error('Archive paths must be normalized.');
    const key = entry.path.replace(/\/$/, '');
    if (paths.has(key)) throw new Error(`Duplicate archive path: ${key}`);
    paths.set(key, entry.directory);
    total += entry.data.length;
    if (total > MAX_CONTENT_BYTES)
      throw new Error('Extracted contents exceed the 100 MiB limit.');
    if (entry.directory && entry.data.length)
      throw new Error('A directory entry unexpectedly contains file data.');
  }
  for (const path of paths.keys()) {
    const parts = path.split('/');
    parts.pop();
    while (parts.length) {
      const parent = parts.join('/');
      if (paths.get(parent) === false)
        throw new Error(`A file is also used as a folder: ${parent}`);
      parts.pop();
    }
  }
}

export function concatenate(chunks: Uint8Array[], length: number): Uint8Array {
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function outputBasename(name: string): string {
  return (
    name
      .replace(/\.(tar\.gz|tgz|zip|tar|gz)$/i, '')
      .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_')
      .replace(/[. ]+$/, '')
      .slice(0, 100) || 'archive'
  );
}
