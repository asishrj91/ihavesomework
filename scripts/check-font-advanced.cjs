const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const JSZip = require('jszip');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(
  path.join(root, 'public/font-converter-advanced/index.html'),
  'utf8'
);
const errors = [];
const consoleBridge = new VirtualConsole();
consoleBridge.on('jsdomError', (error) => errors.push(error.message));
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://example.test/font-converter-advanced/',
  virtualConsole: consoleBridge,
  beforeParse(win) {
    win.TextEncoder = TextEncoder;
    win.TextDecoder = TextDecoder;
    win.WebAssembly = WebAssembly;
    win.structuredClone = structuredClone;
    win.Blob = Blob;
    win.URL.createObjectURL = (blob) => {
      captured = blob;
      return 'blob:local-font';
    };
    win.URL.revokeObjectURL = () => {};
  }
});
let captured;
const win = dom.window;

function fontTables(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags = new Map();
  const count = view.getUint16(4, false);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = Buffer.from(bytes.subarray(at, at + 4)).toString('ascii');
    tags.set(tag, {
      offset: view.getUint32(at + 8, false),
      length: view.getUint32(at + 12, false)
    });
  }
  const maxp = tags.get('maxp');
  assert.ok(maxp && maxp.offset + 6 <= bytes.length);
  return { tags, glyphs: view.getUint16(maxp.offset + 4, false) };
}

async function convert(bytes, filename, format) {
  captured = undefined;
  const input = win.document.getElementById('font');
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [
      {
        name: filename,
        size: bytes.length,
        arrayBuffer: async () =>
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
          )
      }
    ]
  });
  input.dispatchEvent(new win.Event('change'));
  const target = win.document.getElementById('target');
  target.value = format;
  target.dispatchEvent(new win.Event('change'));
  win.document.getElementById('convert').click();
  for (let i = 0; i < 600; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const status = win.document.getElementById('status');
    if (status.className === 'error')
      throw Error(`${filename} → ${format}: ${status.textContent}`);
    if (status.className === 'ok') {
      assert.ok(captured);
      return new Uint8Array(await captured.arrayBuffer());
    }
  }
  throw Error(`${filename} → ${format} timed out.`);
}

async function main() {
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("'wasm-unsafe-eval'"));
  assert.equal(win.document.scripts.length, 1);
  assert.doesNotThrow(() => new vm.Script(win.document.scripts[0].textContent));
  assert.deepEqual(errors, []);
  const ttf = new Uint8Array(
    fs.readFileSync(
      path.join(
        root,
        'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'
      )
    )
  );
  const originalGlyphs = fontTables(ttf).glyphs;
  const woff2 = await convert(ttf, 'LiberationSans-Regular.ttf', 'woff2');
  assert.equal(Buffer.from(woff2.subarray(0, 4)).toString('ascii'), 'wOF2');
  const restored = await convert(woff2, 'LiberationSans-Regular.woff2', 'ttf');
  assert.equal(new DataView(restored.buffer).getUint32(0, false), 0x00010000);
  assert.equal(fontTables(restored).glyphs, originalGlyphs);
  console.log(`WOFF2 round trip: ${originalGlyphs} glyphs preserved.`);

  const cff = new Uint8Array(
    fs.readFileSync(
      path.join(
        root,
        'node_modules/@embedpdf/fonts-kr/fonts/NotoSansKR-Regular.otf'
      )
    )
  );
  const before = fontTables(cff);
  assert.ok(before.tags.has('CFF ') && !before.tags.has('glyf'));
  const converted = await convert(cff, 'NotoSansKR-Regular.otf', 'ttf');
  const after = fontTables(converted);
  assert.ok(
    after.tags.has('glyf') && after.tags.has('loca') && !after.tags.has('CFF ')
  );
  assert.equal(after.glyphs, before.glyphs);
  console.log(
    `CFF → TrueType: ${after.glyphs} glyphs preserved in real OTF fixture.`
  );

  const zip = await JSZip.loadAsync(
    fs.readFileSync(
      path.join(root, 'public/font-converter-advanced/converter-source.zip')
    )
  );
  assert.equal(
    await zip.file('font-flux-js@2.9.0.js').async('string'),
    fs.readFileSync(
      path.join(root, 'scripts/font-advanced/vendor/font-flux-js@2.9.0.js'),
      'utf8'
    )
  );
  assert.ok(zip.file('brotli-wasm/pkg.web/brotli_wasm_bg.wasm'));
  assert.ok(
    zip.file('LICENSE-Font-Flux.txt') && zip.file('LICENSE-Brotli.txt')
  );
  assert.deepEqual(errors, []);
  console.log('Inline page, local WASM, source archive, and licenses checked.');
}
main()
  .then(() => win.close())
  .catch((error) => {
    console.error(error);
    win.close();
    process.exitCode = 1;
  });
