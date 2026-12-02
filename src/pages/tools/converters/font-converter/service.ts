const MAX_FONT_BYTES = 20 * 1024 * 1024;
const WOFF = 0x774f4646;
const TRUE_TYPE = 0x00010000;
const OTTO = 0x4f54544f;
const encoder = new TextEncoder();
const decoder = new TextDecoder('ascii');
interface FontTable {
  tag: string;
  checksum: number;
  data: Uint8Array;
}

function word(view: DataView, offset: number) {
  return view.getUint32(offset, false);
}
function aligned(size: number) {
  return (size + 3) & ~3;
}
function checksum(bytes: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < aligned(bytes.length); i += 4) {
    const value =
      ((bytes[i] || 0) << 24) |
      ((bytes[i + 1] || 0) << 16) |
      ((bytes[i + 2] || 0) << 8) |
      (bytes[i + 3] || 0);
    sum = (sum + value) >>> 0;
  }
  return sum >>> 0;
}
function assertSize(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > MAX_FONT_BYTES)
    throw new Error('Choose a font between 1 byte and 20 MiB.');
}
async function deflate(bytes: Uint8Array, decompress: boolean) {
  const stream = decompress
    ? new DecompressionStream('deflate')
    : new CompressionStream('deflate');
  const result = new Uint8Array(
    await new Response(
      new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream)
    ).arrayBuffer()
  );
  if (result.length > MAX_FONT_BYTES)
    throw new Error('Expanded font exceeds the 20 MiB limit.');
  return result;
}
function stringTag(bytes: Uint8Array, offset: number) {
  const tag = decoder.decode(bytes.subarray(offset, offset + 4));
  if (!/^[\x20-\x7e]{4}$/.test(tag))
    throw new Error('Font has an invalid table name.');
  return tag;
}
function directory(flavor: number, tables: FontTable[]) {
  const count = tables.length;
  const power = count ? 2 ** Math.floor(Math.log2(count)) : 0;
  const bytes = new Uint8Array(12 + count * 16);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, flavor, false);
  view.setUint16(4, count, false);
  view.setUint16(6, power * 16, false);
  view.setUint16(8, power ? Math.log2(power) : 0, false);
  view.setUint16(10, count * 16 - power * 16, false);
  let offset = bytes.length;
  tables.forEach((table, index) => {
    const at = 12 + index * 16;
    encoder.encodeInto(table.tag, bytes.subarray(at, at + 4));
    view.setUint32(at + 4, table.checksum, false);
    view.setUint32(at + 8, offset, false);
    view.setUint32(at + 12, table.data.length, false);
    offset += aligned(table.data.length);
  });
  return bytes;
}

async function sfntToWoff(bytes: Uint8Array): Promise<Uint8Array> {
  assertSize(bytes);
  if (bytes.length < 12) throw new Error('Font header is truncated.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flavor = word(view, 0),
    count = view.getUint16(4, false);
  if (![TRUE_TYPE, OTTO].includes(flavor))
    throw new Error('Choose a TrueType or OpenType SFNT font.');
  if (!count || count > 4096 || 12 + count * 16 > bytes.length)
    throw new Error('Font table directory is invalid.');
  const tables: FontTable[] = [],
    seen = new Set<string>();
  let originalSize = 12 + count * 16;
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16,
      tag = stringTag(bytes, at);
    const expectedChecksum = word(view, at + 4),
      offset = word(view, at + 8),
      length = word(view, at + 12);
    if (seen.has(tag)) throw new Error(`Font has a duplicate ${tag} table.`);
    seen.add(tag);
    if (offset + length > bytes.length || offset < 12 + count * 16)
      throw new Error(`Font table ${tag} is outside the file.`);
    const data = bytes.subarray(offset, offset + length).slice();
    if (tag !== 'head' && checksum(data) !== expectedChecksum)
      throw new Error(`Font table ${tag} failed its checksum check.`);
    tables.push({ tag, checksum: expectedChecksum, data });
    originalSize += aligned(length);
  }
  if (originalSize > MAX_FONT_BYTES)
    throw new Error('Expanded font exceeds the 20 MiB limit.');
  const payloads = await Promise.all(
    tables.map(async (table) => {
      const compressed = await deflate(table.data, false);
      return compressed.length < table.data.length ? compressed : table.data;
    })
  );
  const headerLength = 44 + count * 20;
  const offsets: number[] = [];
  let length = headerLength;
  payloads.forEach((data) => {
    offsets.push(length);
    length += aligned(data.length);
  });
  if (length > MAX_FONT_BYTES)
    throw new Error('Converted WOFF exceeds the 20 MiB limit.');
  const output = new Uint8Array(length),
    out = new DataView(output.buffer);
  out.setUint32(0, WOFF, false);
  out.setUint32(4, flavor, false);
  out.setUint32(8, length, false);
  out.setUint16(12, count, false);
  out.setUint16(14, 0, false);
  out.setUint32(16, originalSize, false);
  out.setUint16(20, view.getUint16(6, false), false);
  out.setUint16(22, view.getUint16(8, false), false);
  // Metadata and private tables are deliberately omitted.
  tables.forEach((table, index) => {
    const at = 44 + index * 20,
      data = payloads[index];
    encoder.encodeInto(table.tag, output.subarray(at, at + 4));
    out.setUint32(at + 4, offsets[index], false);
    out.setUint32(at + 8, data.length, false);
    out.setUint32(at + 12, table.data.length, false);
    out.setUint32(at + 16, table.checksum, false);
    output.set(data, offsets[index]);
  });
  return output;
}

async function woffToSfnt(
  bytes: Uint8Array
): Promise<{ bytes: Uint8Array; flavor: number }> {
  assertSize(bytes);
  if (bytes.length < 44) throw new Error('WOFF header is truncated.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    word(view, 0) !== WOFF ||
    word(view, 8) !== bytes.length ||
    view.getUint16(14, false) !== 0
  )
    throw new Error('Choose a valid WOFF 1.0 font.');
  const flavor = word(view, 4),
    count = view.getUint16(12, false),
    total = word(view, 16);
  if (
    ![TRUE_TYPE, OTTO].includes(flavor) ||
    !count ||
    count > 4096 ||
    44 + count * 20 > bytes.length ||
    total > MAX_FONT_BYTES
  )
    throw new Error('WOFF table directory is invalid or too large.');
  const tables: FontTable[] = [],
    seen = new Set<string>();
  let size = 12 + count * 16;
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20,
      tag = stringTag(bytes, at),
      offset = word(view, at + 4),
      compressedLength = word(view, at + 8),
      originalLength = word(view, at + 12),
      expected = word(view, at + 16);
    if (seen.has(tag)) throw new Error(`WOFF has a duplicate ${tag} table.`);
    seen.add(tag);
    if (
      offset < 44 + count * 20 ||
      offset + compressedLength > bytes.length ||
      !originalLength ||
      originalLength > MAX_FONT_BYTES
    )
      throw new Error(`WOFF table ${tag} has invalid bounds.`);
    const payload = bytes.subarray(offset, offset + compressedLength);
    const data =
      compressedLength < originalLength
        ? await deflate(payload, true)
        : payload.slice();
    if (
      data.length !== originalLength ||
      (tag !== 'head' && checksum(data) !== expected)
    )
      throw new Error(`WOFF table ${tag} failed its length or checksum check.`);
    tables.push({ tag, checksum: expected, data });
    size += aligned(data.length);
  }
  if (size !== total || size > MAX_FONT_BYTES)
    throw new Error('WOFF expanded length does not match its directory.');
  const output = new Uint8Array(size),
    head = directory(flavor, tables),
    out = new DataView(output.buffer);
  output.set(head);
  let offset = head.length;
  tables.forEach((table) => {
    output.set(table.data, offset);
    offset += aligned(table.data.length);
  });
  return { bytes: output, flavor };
}

export async function convertFont(file: File, mode: 'sfnt-woff' | 'woff-sfnt') {
  const input = new Uint8Array(await file.arrayBuffer());
  assertSize(input);
  const filename =
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 100) || 'font';
  if (mode === 'sfnt-woff') {
    if (/\.woff2?$/i.test(file.name))
      throw new Error('Choose a .ttf or .otf SFNT font.');
    const converted = await sfntToWoff(input);
    return {
      blob: new Blob([new Uint8Array(converted)], { type: 'font/woff' }),
      filename: `${filename}.woff`
    };
  }
  if (!file.name.toLowerCase().endsWith('.woff'))
    throw new Error('Choose a WOFF 1.0 file. WOFF2 needs a separate codec.');
  const converted = await woffToSfnt(input);
  const extension = converted.flavor === OTTO ? 'otf' : 'ttf';
  return {
    blob: new Blob([new Uint8Array(converted.bytes)], {
      type: extension === 'otf' ? 'font/otf' : 'font/ttf'
    }),
    filename: `${filename}.${extension}`
  };
}
