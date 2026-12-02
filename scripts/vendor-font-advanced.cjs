// Build a standalone GPL font converter. Inputs are reviewed local vendor files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const JSZip = require('jszip');

const root = path.resolve(__dirname, '..');
const fontFluxPath = path.join(
  __dirname,
  'font-advanced/vendor/font-flux-js@2.9.0.js'
);
const brotliRoot = path.join(
  __dirname,
  'font-advanced/vendor/brotli-wasm-3.0.1/package'
);
const brotliModule = path.join(brotliRoot, 'pkg.web/brotli_wasm.js');
const brotliWasm = path.join(brotliRoot, 'pkg.web/brotli_wasm_bg.wasm');
const out = path.join(root, 'public/font-converter-advanced');
const template = fs.readFileSync(
  path.join(__dirname, 'font-advanced/page.html'),
  'utf8'
);
const adapter = fs.readFileSync(
  path.join(__dirname, 'font-advanced/adapter.js'),
  'utf8'
);
const original = fs.readFileSync(fontFluxPath, 'utf8');
const brotliBytes = fs.readFileSync(brotliWasm);
const brotliSource = fs.readFileSync(brotliModule, 'utf8');
const brotliLicense = fs.readFileSync(path.join(brotliRoot, 'LICENSE'), 'utf8');
const gpl = fs.readFileSync(
  path.join(__dirname, 'font-advanced/vendor/LICENSE-Font-Flux.txt'),
  'utf8'
);

if (
  !original.includes('export { Eb as FontFlux') ||
  !original.includes('await import("node:zlib")') ||
  !original.includes('await import("brotli-wasm")')
)
  throw Error(
    'The supplied Font Flux module differs from the reviewed 2.9.0 layout.'
  );
if (brotliBytes.length < 100_000 || brotliBytes.length > 4_000_000)
  throw Error('Unexpected Brotli WebAssembly size.');

// The standalone browser page contains no Node imports or runtime network requests.
const browserEngine = original
  .replace(
    'await import("node:zlib")',
    'await Promise.reject(Error("Browser Brotli only"))'
  )
  .replace(
    'await import("brotli-wasm")',
    'await Promise.resolve({ default: globalThis.__fontBrotli })'
  );
const scratch = path.join(root, 'node_modules/.cache/font-advanced-build');
fs.mkdirSync(scratch, { recursive: true });
fs.writeFileSync(path.join(scratch, 'engine-browser.mjs'), browserEngine);
const entry = `import initBrotli, * as brotli from './scripts/font-advanced/vendor/brotli-wasm-3.0.1/package/pkg.web/brotli_wasm.js';
import { FontFlux, initWoff2 } from './node_modules/.cache/font-advanced-build/engine-browser.mjs';
const wasmBytes = Uint8Array.from(atob('${brotliBytes.toString(
  'base64'
)}'), char => char.charCodeAt(0));
const engineReady = initBrotli(wasmBytes).then(() => {
  globalThis.__fontBrotli = brotli;
  return initWoff2();
});
${adapter}`;

async function main() {
  const bundled = await esbuild.build({
    stdin: {
      contents: entry,
      resolveDir: root,
      sourcefile: 'font-advanced-entry.mjs',
      loader: 'js'
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    logLevel: 'warning'
  });
  const script = bundled.outputFiles[0].text.replace(
    /<\/script/gi,
    '<\\/script'
  );
  const html = template.replace(
    '<!-- FONT_SCRIPTS -->',
    () => `<script>${script}</script>`
  );
  if (html.includes('<!-- FONT_SCRIPTS -->'))
    throw Error('Font script injection failed.');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), html);
  fs.writeFileSync(path.join(out, 'LICENSE-Font-Flux.txt'), gpl);
  fs.writeFileSync(path.join(out, 'LICENSE-Brotli.txt'), brotliLicense);
  const hash = crypto.createHash('sha256').update(original).digest('hex');
  const notice = `Advanced font converter for ihavesomework\n\nFont Flux JS 2.9.0: https://github.com/mattlag/Font-Flux-JS (GPL-3.0-only).\nSupplied module SHA-256: ${hash}\nBrowser modification: replace Node and package Brotli imports with an inlined brotli-wasm instance.\nLocal UI, size checks, output validation, and isolated page: scripts/font-advanced/.\nBrotli WASM 3.0.1: https://github.com/httptoolkit/brotli-wasm (Apache-2.0).\nPako code is included in the supplied Font Flux build; see upstream notices.\nThe converter works locally and makes no network requests.\nThe source bundle includes the supplied module, modification, UI, Brotli files, and build recipe.\nFont licenses remain with their respective font files; users should check them before converting.\n`;
  fs.writeFileSync(path.join(out, 'NOTICE.txt'), notice);

  const sources = new JSZip();
  const add = (name, content) => sources.file(name, content);
  add('font-flux-js@2.9.0.js', original);
  add('engine-browser.mjs', browserEngine);
  add('adapter.js', adapter);
  add('page.html', template);
  add('brotli-wasm/pkg.web/brotli_wasm.js', brotliSource);
  add('brotli-wasm/pkg.web/brotli_wasm_bg.wasm', brotliBytes);
  add('LICENSE-Font-Flux.txt', gpl);
  add('LICENSE-Brotli.txt', brotliLicense);
  add('NOTICE.txt', notice);
  add('vendor-font-advanced.cjs', fs.readFileSync(__filename, 'utf8'));
  add(
    'README.txt',
    'Rebuild from repository root: node scripts/vendor-font-advanced.cjs\nRequires esbuild and jszip from the application dev dependencies. Place the supplied Font Flux module and brotli-wasm package at the documented input paths.\n'
  );
  fs.writeFileSync(
    path.join(out, 'converter-source.zip'),
    await sources.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  );
  console.log(
    `Built local font converter (${(html.length / 1024 / 1024).toFixed(
      2
    )} MiB HTML).`
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
