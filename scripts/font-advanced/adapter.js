// Standalone GPL-3.0 font converter UI. FontFlux and Brotli are bundled locally.
const MAX_INPUT = 20 * 1024 * 1024;
const MAX_OUTPUT = 40 * 1024 * 1024;
const WOFF2 = 0x774f4632;
const TTF = 0x00010000;
const OTF = 0x4f54544f;
const input = document.getElementById('font');
const target = document.getElementById('target');
const button = document.getElementById('convert');
const status = document.getElementById('status');
const result = document.getElementById('result');
let selected = null;
let downloadUrl = '';
let busy = false;

function message(text, kind = '') {
  status.textContent = text;
  status.className = kind;
}

function clearResult() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = '';
  result.hidden = true;
  message('');
}

function inspect(bytes) {
  if (bytes.length < 48) throw Error('This font is too short.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = view.getUint32(0, false);
  if (signature === WOFF2) {
    if (
      view.getUint32(8, false) !== bytes.length ||
      view.getUint32(16, false) > MAX_INPUT
    )
      throw Error('The WOFF2 header is invalid or expands beyond 20 MiB.');
    return 'woff2';
  }
  if (signature === TTF) return 'ttf';
  if (signature === OTF) return 'otf';
  throw Error('Choose a TTF, OTF, or WOFF2 font.');
}

function choose(file) {
  if (busy) return;
  clearResult();
  selected = null;
  button.disabled = true;
  document.getElementById('filename').textContent = '';
  if (!file) return;
  if (
    !/\.(ttf|otf|woff2)$/i.test(file.name) ||
    !file.size ||
    file.size > MAX_INPUT
  ) {
    message('Choose a TTF, OTF, or WOFF2 file no larger than 20 MiB.', 'error');
    return;
  }
  selected = file;
  button.disabled = false;
  document.getElementById('filename').textContent = file.name;
}

input.addEventListener('change', () => choose(input.files[0]));
target.addEventListener('change', clearResult);
document
  .getElementById('drop')
  .addEventListener('dragover', (event) => event.preventDefault());
document.getElementById('drop').addEventListener('drop', (event) => {
  event.preventDefault();
  if (busy) return;
  if (event.dataTransfer.files.length !== 1) {
    clearResult();
    message('Choose one font at a time.', 'error');
    return;
  }
  choose(event.dataTransfer.files[0]);
});

button.addEventListener('click', async () => {
  if (!selected || busy) return;
  busy = true;
  clearResult();
  button.disabled = true;
  input.disabled = true;
  target.disabled = true;
  document.getElementById('progress').hidden = false;
  try {
    message('Loading local font engine…');
    await engineReady;
    const source = new Uint8Array(await selected.arrayBuffer());
    const sourceFormat = inspect(source);
    const outputFormat = target.value;
    if (sourceFormat === outputFormat)
      throw Error('Choose a different output format.');
    message('Reading font and converting outlines…');
    await new Promise((resolve) => setTimeout(resolve, 30));
    const font = FontFlux.open(source);
    if (font.format === 'cff2')
      throw Error('Variable CFF2 fonts are not supported.');
    const converted = new Uint8Array(font.export({ format: outputFormat }));
    if (!converted.length || converted.length > MAX_OUTPUT)
      throw Error('Converted font exceeds the 40 MiB output limit.');
    const actual = inspect(converted);
    if (actual !== outputFormat)
      throw Error('The output font has the wrong format.');
    const reopened = FontFlux.open(converted);
    if (!reopened.glyphCount || reopened.glyphCount !== font.glyphCount)
      throw Error('The converted font lost glyphs.');
    if (outputFormat === 'ttf' && reopened.format !== 'truetype')
      throw Error('The output does not contain TrueType outlines.');
    if (outputFormat === 'otf' && reopened.format !== 'cff')
      throw Error('The output does not contain CFF outlines.');
    const report = reopened.validate();
    if (!report.valid)
      throw Error('The converted font failed structural validation.');
    const stem =
      selected.name
        .replace(/\.[^.]+$/, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .slice(0, 100) || 'font';
    const filename = `${stem}.${outputFormat}`;
    const mime =
      outputFormat === 'woff2' ? 'font/woff2' : `font/${outputFormat}`;
    downloadUrl = URL.createObjectURL(new Blob([converted], { type: mime }));
    const link = document.getElementById('download');
    link.href = downloadUrl;
    link.download = filename;
    link.textContent = `Download ${filename}`;
    document.getElementById('summary').textContent =
      `${font.glyphCount.toLocaleString()} glyphs · ${(
        converted.length / 1024
      ).toFixed(1)} KiB`;
    result.hidden = false;
    message('Conversion complete.', 'ok');
  } catch (error) {
    message(
      error instanceof Error ? error.message : 'Could not convert this font.',
      'error'
    );
  } finally {
    busy = false;
    button.disabled = !selected;
    input.disabled = false;
    target.disabled = false;
    document.getElementById('progress').hidden = true;
  }
});
window.addEventListener('pagehide', () => {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
});
