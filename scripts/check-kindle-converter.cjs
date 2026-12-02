// Exercise the shipped engine using an emulated DOM, without browser automation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { JSDOM } = require('jsdom');
const JSZip = require('jszip');
const root = path.resolve(__dirname, '..');
const win = new JSDOM('<!doctype html><html><body></body></html>').window;
const context = vm.createContext({
  document: win.document,
  DOMParser: win.DOMParser,
  XMLSerializer: win.XMLSerializer,
  Node: win.Node,
  NodeFilter: win.NodeFilter,
  Element: win.Element,
  JSZip,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  ArrayBuffer,
  DataView,
  atob,
  btoa,
  URL,
  crypto: webcrypto,
  console,
  setTimeout,
  clearTimeout
});
const engine = fs.readFileSync(
  path.join(root, 'public/kindle-converter/engine.js'),
  'utf8'
);
const adapter = fs.readFileSync(
  path.join(root, 'public/kindle-converter/adapter.js'),
  'utf8'
);
vm.runInContext(engine + adapter.split('const bookInput =')[0], context);

async function fixture(encrypted = false) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/package.opf"/></rootfiles></container>'
  );
  zip.file(
    'book/package.opf',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:123</dc:identifier><dc:title>Unicode café book</dc:title><dc:creator>Test author</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>'
  );
  zip.file(
    'book/one.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>First</title></head><body><h1 id="start">Chapter one</h1><p>Unicode: café — தமிழ்.</p><a href="two.xhtml#end">Next chapter</a></body></html>'
  );
  zip.file(
    'book/two.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Second</title></head><body><h1 id="end">Chapter two</h1><p>The end.</p></body></html>'
  );
  zip.file(
    'book/nav.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="one.xhtml#start">First</a></li><li><a href="two.xhtml#end">Second</a></li></ol></nav></body></html>'
  );
  if (encrypted) zip.file('META-INF/encryption.xml', '<encryption/>');
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
async function main() {
  for (const [format, version] of [
    ['azw3', 8],
    ['mobi', 6]
  ]) {
    context.input = await fixture();
    context.format = format;
    context.epub = await vm.runInContext(
      'parseEpub(input, { mobi: format === "mobi", kf8: format === "azw3", css: "profile" })',
      context
    );
    assert.equal(context.epub.metadata.title, 'Unicode café book');
    assert.equal(context.epub.chapters.length, 2);
    const bytes = vm.runInContext('convertToAzw3(epub, format)', context);
    const data = Buffer.from(bytes);
    assert.equal(data.toString('ascii', 60, 68), 'BOOKMOBI');
    const count = data.readUInt16BE(76);
    assert.ok(count > 2);
    const first = data.readUInt32BE(78);
    assert.equal(data.toString('ascii', first + 16, first + 20), 'MOBI');
    assert.equal(data.readUInt32BE(first + 36), version);
    const textRecords = data.readUInt16BE(first + 8);
    assert.ok(textRecords > 0 && textRecords < count);
    assert.equal(
      data.readUInt16BE(first),
      1,
      'fixture uses uncompressed PalmDOC text'
    );
    const text = Buffer.concat(
      Array.from({ length: textRecords }, (_, i) => {
        const from = data.readUInt32BE(78 + (i + 1) * 8);
        const to = data.readUInt32BE(78 + (i + 2) * 8);
        const record = data.subarray(from, to);
        // Extra-data flag bit 0 encodes UTF-8 overlap in the last byte.
        return record.subarray(
          0,
          record.length - ((record[record.length - 1] & 3) + 1)
        );
      })
    ).toString('utf8');
    assert.ok(text.includes('தமிழ்'), 'Unicode chapter text survives');
    assert.ok(text.includes('The end.'), 'second chapter text survives');
    let prev = first;
    for (let i = 1; i < count; i++) {
      const offset = data.readUInt32BE(78 + i * 8);
      assert.ok(offset > prev && offset < data.length);
      prev = offset;
    }
    const header = data.subarray(first, data.readUInt32BE(86));
    assert.ok(header.includes(Buffer.from('Unicode café book')));
    console.log(
      `${format.toUpperCase()}: two chapters, Unicode metadata, valid record directory and MOBI v${version} header.`
    );
  }
  context.input = await fixture(true);
  await assert.rejects(
    vm.runInContext('loadBoundedEpub(input)', context),
    /Encrypted/
  );
  context.input = new Uint8Array([1, 2, 3]);
  await assert.rejects(vm.runInContext('loadBoundedEpub(input)', context));
  context.input = new Uint8Array(20 * 1024 * 1024 + 1);
  await assert.rejects(
    vm.runInContext('loadBoundedEpub(input)', context),
    /20 MiB/
  );
  const bomb = new JSZip();
  bomb.file('mimetype', 'application/epub+zip');
  bomb.file('huge.txt', new Uint8Array(16 * 1024 * 1024 + 1));
  context.input = await bomb.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE'
  });
  await assert.rejects(
    vm.runInContext('loadBoundedEpub(input)', context),
    /16 MiB/
  );
  const page = fs.readFileSync(
    path.join(root, 'public/kindle-converter/index.html'),
    'utf8'
  );
  assert.ok(page.includes("connect-src 'none'"));
  assert.ok(!page.includes('serviceWorker.register'));
  assert.ok(!page.includes('<!-- CONVERTER_SCRIPTS -->'));
  const rendered = new JSDOM(page);
  assert.equal(rendered.window.document.scripts.length, 2);
  for (const script of rendered.window.document.scripts)
    assert.doesNotThrow(() => new vm.Script(script.textContent));
  rendered.window.close();
  const sources = await JSZip.loadAsync(
    fs.readFileSync(
      path.join(root, 'public/kindle-converter/converter-source.zip')
    )
  );
  assert.equal(await sources.file('engine.js').async('string'), engine);
  assert.equal(await sources.file('adapter.js').async('string'), adapter);
  console.log(
    'Invalid/encrypted/oversized input and source-distribution checks passed.'
  );
}
main()
  .then(() => win.close())
  .catch((error) => {
    console.error(error);
    win.close();
    process.exitCode = 1;
  });
