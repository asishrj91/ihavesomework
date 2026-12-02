// ihavesomework standalone converter adapter. GPL-3.0.
const INPUT_LIMIT = 20 * 1024 * 1024;
const ENTRY_LIMIT = 16 * 1024 * 1024;
const EXPANDED_LIMIT = 80 * 1024 * 1024;
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
async function loadBoundedEpub(buf) {
  if (buf.byteLength > INPUT_LIMIT)
    throw Error('Choose an EPUB no larger than 20 MiB.');
  const zip = await JSZip.loadAsync(buf, { decodeFileName: decodeZipName });
  const entries = Object.values(zip.files);
  if (entries.length > 1500)
    throw Error('The EPUB has more than 1,500 archive entries.');
  if (zip.file('META-INF/encryption.xml'))
    throw Error('Encrypted EPUBs and obfuscated fonts are not supported.');
  let declared = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const name = entry.unsafeOriginalName || entry.name;
    if (name.split('/').includes('..') || /^[\\/]|^[a-z]:/i.test(name))
      throw Error('The EPUB contains an unsafe archive path.');
    const size = entry._data.uncompressedSize;
    if (!Number.isSafeInteger(size) || size < 0 || size > ENTRY_LIMIT)
      throw Error('An EPUB entry exceeds 16 MiB.');
    declared += size;
    if (declared > EXPANDED_LIMIT)
      throw Error('Expanded EPUB contents exceed 80 MiB.');
    // Cache bounded bytes: engine reads text and images through uint8array only.
    let cached;
    entry.async = (type) => {
      if (type !== 'uint8array')
        return Promise.reject(Error('Unsupported archive read type.'));
      if (!cached)
        cached = new Promise((resolve, reject) => {
          const chunks = [];
          let length = 0,
            failed = false,
            crc = 0xffffffff;
          const stream = entry.internalStream('uint8array');
          stream
            .on('data', (chunk) => {
              if (failed) return;
              length += chunk.length;
              if (length > size || length > ENTRY_LIMIT) {
                failed = true;
                stream.pause();
                chunks.length = 0;
                reject(Error('EPUB entry expands beyond its declared size.'));
                return;
              }
              for (const byte of chunk)
                crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
              chunks.push(chunk);
            })
            .on('error', reject)
            .on('end', () => {
              if (failed) return;
              if (length !== size) {
                reject(Error('Truncated EPUB entry.'));
                return;
              }
              if ((crc ^ 0xffffffff) >>> 0 !== entry._data.crc32 >>> 0) {
                reject(Error('An EPUB entry failed its integrity check.'));
                return;
              }
              const bytes = new Uint8Array(length);
              let at = 0;
              for (const chunk of chunks) {
                bytes.set(chunk, at);
                at += chunk.length;
              }
              resolve(bytes);
            })
            .resume();
        });
      return cached;
    };
  }
  const mimetype = zip.file('mimetype');
  if (
    !mimetype ||
    new TextDecoder().decode(await mimetype.async('uint8array')).trim() !==
      'application/epub+zip'
  )
    throw Error(
      'This file is not an EPUB archive (missing or invalid mimetype).'
    );
  return zip;
}

const bookInput = document.getElementById('book');
const convertButton = document.getElementById('convert');
const status = document.getElementById('status');
const result = document.getElementById('result');
const progress = document.getElementById('progress');
let chosen = null,
  downloadUrl = '',
  busy = false;
function clearOutput() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = '';
  result.hidden = true;
  status.textContent = '';
  status.className = '';
}
function chooseBook(file) {
  if (busy) return;
  clearOutput();
  chosen = null;
  convertButton.disabled = true;
  document.getElementById('filename').textContent = '';
  if (!file) return;
  if (!/\.epub$/i.test(file.name) || !file.size || file.size > INPUT_LIMIT) {
    status.className = 'error';
    status.textContent = 'Choose a non-empty EPUB no larger than 20 MiB.';
    return;
  }
  chosen = file;
  convertButton.disabled = false;
  document.getElementById('filename').textContent = file.name;
}
bookInput.addEventListener('change', () => chooseBook(bookInput.files[0]));
document.getElementById('formats').addEventListener('change', clearOutput);
document
  .getElementById('drop')
  .addEventListener('dragover', (e) => e.preventDefault());
document.getElementById('drop').addEventListener('drop', (e) => {
  e.preventDefault();
  if (busy) return;
  if (e.dataTransfer.files.length !== 1) {
    clearOutput();
    status.textContent = 'Choose one EPUB at a time.';
    return;
  }
  chooseBook(e.dataTransfer.files[0]);
});
convertButton.addEventListener('click', async () => {
  if (!chosen || busy) return;
  busy = true;
  clearOutput();
  progress.hidden = false;
  convertButton.disabled = true;
  bookInput.disabled = true;
  document.getElementById('formats').disabled = true;
  try {
    status.textContent = 'Reading book…';
    const format = document.querySelector('input[name="format"]:checked').value;
    const epub = await parseEpub(await chosen.arrayBuffer(), {
      mobi: format === 'mobi',
      kf8: format === 'azw3',
      css: 'profile'
    });
    status.textContent = `Converting ${epub.chapters.length} chapters…`;
    await new Promise((resolve) => setTimeout(resolve, 30));
    const bytes = convertToAzw3(epub, format);
    if (bytes.length > EXPANDED_LIMIT)
      throw Error('Converted book exceeds 80 MiB.');
    if (
      bytes.length < 78 ||
      new TextDecoder().decode(bytes.subarray(60, 68)) !== 'BOOKMOBI'
    )
      throw Error('The converter did not produce a valid Kindle container.');
    downloadUrl = URL.createObjectURL(
      new Blob([bytes], { type: 'application/vnd.amazon.ebook' })
    );
    const link = document.getElementById('download');
    link.href = downloadUrl;
    link.download =
      chosen.name
        .replace(/\.epub$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .slice(0, 120) +
      '.' +
      format;
    link.textContent = `Download ${format.toUpperCase()}`;
    document.getElementById('summary').textContent = `${
      epub.metadata.title
    } · ${epub.chapters.length} chapters · ${(bytes.length / 1024).toFixed(
      1
    )} KiB`;
    result.hidden = false;
    status.className = 'ok';
    status.textContent = 'Conversion complete.';
  } catch (error) {
    status.className = 'error';
    status.textContent =
      error instanceof Error ? error.message : 'Could not convert this EPUB.';
  } finally {
    busy = false;
    progress.hidden = true;
    convertButton.disabled = !chosen;
    bookInput.disabled = false;
    document.getElementById('formats').disabled = false;
  }
});
window.addEventListener('pagehide', () => {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
});
