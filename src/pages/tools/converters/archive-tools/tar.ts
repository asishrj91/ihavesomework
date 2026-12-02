import { ArchiveEntry } from './types';
import {
  concatenate,
  decode,
  encoder,
  MAX_ARCHIVE_BYTES,
  MAX_CONTENT_BYTES,
  MAX_ENTRIES,
  safePath,
  validateEntries
} from './shared';

const BLOCK = 512;
const padded = (size: number) => Math.ceil(size / BLOCK) * BLOCK;
const text = (block: Uint8Array, start: number, length: number) => {
  const bytes = block.subarray(start, start + length);
  const end = bytes.indexOf(0);
  return decode(end < 0 ? bytes : bytes.subarray(0, end));
};

function number(block: Uint8Array, start: number, length: number): number {
  const field = block.subarray(start, start + length);
  if (field[0] & 0x80) {
    if (field[0] & 0x40)
      throw new Error('Negative TAR numeric fields are unsupported.');
    let value = field[0] & 0x7f;
    for (const byte of field.subarray(1)) value = value * 256 + byte;
    if (!Number.isSafeInteger(value))
      throw new Error('TAR numeric field is too large.');
    return value;
  }
  const value = text(block, start, length).trim();
  if (value && !/^[0-7]+$/.test(value))
    throw new Error('Invalid TAR numeric field.');
  const result = value ? parseInt(value, 8) : 0;
  if (!Number.isSafeInteger(result))
    throw new Error('TAR numeric field is too large.');
  return result;
}

function readPax(bytes: Uint8Array): Record<string, string> {
  const fields: Record<string, string> = Object.create(null);
  let pos = 0;
  while (pos < bytes.length) {
    const space = bytes.indexOf(32, pos);
    if (space < pos || space - pos > 10)
      throw new Error('Invalid TAR extended header.');
    const digits = decode(bytes.subarray(pos, space));
    if (!/^[1-9]\d*$/.test(digits))
      throw new Error('Invalid TAR extended header length.');
    const size = Number(digits);
    if (
      size <= space - pos + 2 ||
      pos + size > bytes.length ||
      bytes[pos + size - 1] !== 10
    )
      throw new Error('Truncated TAR extended header.');
    const record = decode(bytes.subarray(space + 1, pos + size - 1));
    const equals = record.indexOf('=');
    if (equals < 1) throw new Error('Invalid TAR extended header record.');
    const key = record.slice(0, equals);
    if (
      /sparse/i.test(key) ||
      key === 'SCHILY.realsize' ||
      (key === 'SCHILY.filetype' && record.slice(equals + 1) === 'sparse')
    )
      throw new Error('Sparse TAR files are not supported.');
    fields[key] = record.slice(equals + 1);
    pos += size;
  }
  return fields;
}

export function readTar(bytes: Uint8Array): ArchiveEntry[] {
  if (
    bytes.length < 1024 ||
    bytes.length > MAX_ARCHIVE_BYTES ||
    bytes.length % BLOCK
  )
    throw new Error('Invalid or truncated TAR archive.');
  const entries: ArchiveEntry[] = [];
  let offset = 0;
  let contentSize = 0;
  let headers = 0;
  let globalPax: Record<string, string> = Object.create(null);
  let localPax: Record<string, string> = Object.create(null);
  let longName = '';
  let pending = false;
  let ended = false;
  while (offset + BLOCK <= bytes.length) {
    const header = bytes.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) {
      if (
        offset + 1024 > bytes.length ||
        bytes.subarray(offset).some((byte) => byte !== 0)
      )
        throw new Error(
          'TAR end markers are missing or contain trailing data.'
        );
      ended = true;
      break;
    }
    if (++headers > MAX_ENTRIES * 3 + 20)
      throw new Error('Too many TAR headers.');
    let checksum = 0;
    let signedChecksum = 0;
    header.forEach((byte, index) => {
      const value = index >= 148 && index < 156 ? 32 : byte;
      checksum += value;
      signedChecksum += value > 127 ? value - 256 : value;
    });
    const expected = number(header, 148, 8);
    if (expected !== checksum && expected !== signedChecksum)
      throw new Error(
        'TAR header checksum failed. The archive may be damaged.'
      );
    const type = String.fromCharCode(header[156] || 48);
    const extension = ['x', 'g', 'L'].includes(type);
    const metadata = { ...globalPax, ...localPax };
    let size = number(header, 124, 12);
    if (!extension && metadata.size !== undefined) {
      if (!/^\d+$/.test(metadata.size))
        throw new Error('Invalid extended TAR file size.');
      size = Number(metadata.size);
    }
    if (!Number.isSafeInteger(size) || size > MAX_CONTENT_BYTES)
      throw new Error('Extracted contents exceed the 100 MiB limit.');
    const end = offset + BLOCK + size;
    const next = offset + BLOCK + padded(size);
    if (next > bytes.length) throw new Error('Truncated TAR file contents.');
    const data = bytes.subarray(offset + BLOCK, end);
    offset = next;
    if (extension) {
      if (size > 1024 * 1024)
        throw new Error('TAR extended header is too large.');
      if (type === 'L') {
        longName = decode(data).replace(/\x00+$/, '');
        pending = true;
      } else if (type === 'g') {
        globalPax = { ...globalPax, ...readPax(data) };
      } else {
        localPax = { ...localPax, ...readPax(data) };
        pending = true;
      }
      continue;
    }
    if (type !== '0' && type !== '5')
      throw new Error(
        'This TAR contains links, special files, or an unsupported entry type. Only regular files and folders are supported.'
      );
    let name = text(header, 0, 100);
    // GNU headers reuse the USTAR prefix area for other metadata.
    if (text(header, 257, 6) === 'ustar') {
      const prefix = text(header, 345, 155);
      if (prefix) name = prefix + '/' + name;
    }
    name = metadata.path || longName || name;
    const directory = type === '5';
    const modified =
      metadata.mtime === undefined
        ? number(header, 136, 12)
        : Number(metadata.mtime);
    if (
      !Number.isFinite(modified) ||
      !Number.isFinite(new Date(modified * 1000).getTime())
    )
      throw new Error('Invalid TAR modification date.');
    localPax = Object.create(null);
    longName = '';
    pending = false;
    // A TAR made from a directory commonly includes a harmless ./ root entry.
    if (directory && (name === '.' || /^(\.\/)+$/.test(name)) && size === 0)
      continue;
    contentSize += size;
    if (contentSize > MAX_CONTENT_BYTES)
      throw new Error('Extracted contents exceed the 100 MiB limit.');
    entries.push({
      path: safePath(name, directory),
      directory,
      data,
      modified: new Date(modified * 1000)
    });
    if (entries.length > MAX_ENTRIES)
      throw new Error('Use an archive with at most 2,000 entries.');
  }
  if (!ended || pending)
    throw new Error('TAR archive is missing its final file or end markers.');
  validateEntries(entries);
  return entries;
}

function writeText(
  header: Uint8Array,
  offset: number,
  length: number,
  value: string
) {
  const bytes = encoder.encode(value);
  if (bytes.length > length) throw new Error('TAR header text is too long.');
  header.set(bytes, offset);
}

function writeOctal(
  header: Uint8Array,
  offset: number,
  length: number,
  value: number
) {
  const octal = Math.floor(value).toString(8);
  if (value < 0 || octal.length >= length)
    throw new Error('TAR numeric field is out of range.');
  writeText(header, offset, length, octal.padStart(length - 1, '0') + '\0');
}

function makeHeader(
  name: string,
  size: number,
  type: string,
  modified: Date
): Uint8Array {
  const header = new Uint8Array(BLOCK);
  writeText(header, 0, 100, name);
  writeOctal(header, 100, 8, type === '5' ? 0o755 : 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(
    header,
    136,
    12,
    Math.max(
      0,
      Math.min(0o77777777777, Math.floor(modified.getTime() / 1000) || 0)
    )
  );
  header.fill(32, 148, 156);
  header[156] = type.charCodeAt(0);
  writeText(header, 257, 6, 'ustar\0');
  writeText(header, 263, 2, '00');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  writeText(header, 148, 8, checksum.toString(8).padStart(6, '0') + '\0 ');
  return header;
}

function paxRecord(key: string, value: string): Uint8Array {
  const record = `${key}=${value}\n`;
  const bytes = encoder.encode(record).length;
  let length = bytes + 2;
  while (String(length).length + 1 + bytes !== length)
    length = String(length).length + 1 + bytes;
  return encoder.encode(`${length} ${record}`);
}

export function writeTar(entries: ArchiveEntry[]): Uint8Array {
  validateEntries(entries);
  const chunks: Uint8Array[] = [];
  let total = 1024;
  for (const [index, entry] of entries.entries()) {
    let name = entry.path;
    if (encoder.encode(name).length > 100 || /[^\x20-\x7e]/.test(name)) {
      const pax = paxRecord('path', name);
      chunks.push(
        makeHeader(`PaxHeaders/${index}`, pax.length, 'x', entry.modified),
        pax,
        new Uint8Array(padded(pax.length) - pax.length)
      );
      total += BLOCK + padded(pax.length);
      name = `entry-${index}${entry.directory ? '/' : ''}`;
    }
    chunks.push(
      makeHeader(
        name,
        entry.data.length,
        entry.directory ? '5' : '0',
        entry.modified
      ),
      entry.data,
      new Uint8Array(padded(entry.data.length) - entry.data.length)
    );
    total += BLOCK + padded(entry.data.length);
    if (total > MAX_ARCHIVE_BYTES)
      throw new Error('The output archive exceeds the 110 MiB limit.');
  }
  chunks.push(new Uint8Array(1024));
  return concatenate(chunks, total);
}
