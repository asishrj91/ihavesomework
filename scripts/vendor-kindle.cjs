// Build the standalone GPL converter from a reviewed, pinned upstream checkout.
// Run after cloning Ken-B/epub-to-kindle into node_modules/.cache/kindle-source.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const JSZip = require('jszip');
const root = path.resolve(__dirname, '..');
const upstream = path.join(root, 'node_modules/.cache/kindle-source');
const revision = '82361babb5ea5e96e935f88f8627a72e5c4a0ef2';
if (
  execFileSync('git', ['-C', upstream, 'rev-parse', 'HEAD'], {
    encoding: 'utf8'
  }).trim() !== revision
)
  throw Error(
    'Unexpected upstream revision. Review it before updating this pin.'
  );
const out = path.join(root, 'public/kindle-converter');
fs.mkdirSync(out, { recursive: true });
const original = fs
  .readFileSync(path.join(upstream, 'docs/index.html'), 'utf8')
  .replace(/\r\n/g, '\n');
const start = original.indexOf('<script>') + '<script>'.length;
const end = original.indexOf('// ─── UI ', start);
if (start < 8 || end < start) throw Error('Upstream entry points changed.');
let engine = original
  .slice(start, end)
  .replace(
    "document.getElementById('appVersion').textContent = APP_VERSION;",
    ''
  )
  .replace(
    'await JSZip.loadAsync(buf, {decodeFileName: decodeZipName})',
    'await loadBoundedEpub(buf)'
  );
engine =
  '// Modified for ihavesomework, 2026-11-04: standalone UI and bounded local ZIP reads. GPL-3.0.\n' +
  engine;
const adapter = fs.readFileSync(
  path.join(__dirname, 'kindle/adapter.js'),
  'utf8'
);
const template = fs.readFileSync(
  path.join(__dirname, 'kindle/page.html'),
  'utf8'
);
const jszip = fs.readFileSync(
  path.join(root, 'node_modules/jszip/dist/jszip.min.js'),
  'utf8'
);
const html = template.replace(
  '<!-- CONVERTER_SCRIPTS -->',
  () => `<script>${jszip}</script>\n<script>${engine}\n${adapter}</script>`
);
const notice = `Standalone EPUB to Kindle converter\n\nBased on https://github.com/Ken-B/epub-to-kindle at ${revision}.\nEngine: GPL-3.0, including upstream notices for Calibre and its other sources.\nLocal modifications: isolated UI, no network requests or service worker, bounded ZIP reading, encrypted EPUB rejection, file size checks, explicit conversion button, output validation.\nThe modified application source is included in converter-source.zip.\nJSZip is distributed under its MIT license (JSZip-LICENSE.txt).\nThis tool comes WITHOUT ANY WARRANTY; redistribution and modification are permitted under GPL-3.0.\n`;
const files = {
  'index.html': html,
  'engine.js': engine,
  'adapter.js': adapter,
  'page.html': template,
  'jszip.min.js': jszip,
  'LICENSE.txt': fs.readFileSync(path.join(upstream, 'LICENSE'), 'utf8'),
  'JSZip-LICENSE.txt': fs.readFileSync(
    path.join(root, 'node_modules/jszip/LICENSE.markdown'),
    'utf8'
  ),
  'NOTICE.txt': notice,
  'build.cjs':
    "const fs=require('node:fs');const template=fs.readFileSync('page.html','utf8');fs.writeFileSync('index.html',template.replace('<!-- CONVERTER_SCRIPTS -->',()=>'<script>'+fs.readFileSync('jszip.min.js','utf8')+'</script><script>'+fs.readFileSync('engine.js','utf8')+'\\n'+fs.readFileSync('adapter.js','utf8')+'</script>'));\n"
};
const zip = new JSZip();
for (const [name, data] of Object.entries(files)) {
  if (!['build.cjs', 'page.html', 'jszip.min.js'].includes(name)) {
    fs.writeFileSync(path.join(out, name), data);
  }
  zip.file(name, data);
}
zip
  .generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  .then((data) => {
    fs.writeFileSync(path.join(out, 'converter-source.zip'), data);
    console.log(`Prepared standalone Kindle converter at ${revision}.`);
  });
