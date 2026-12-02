const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body></body></html>', {
  url: 'http://localhost/career/business-card-maker'
});
for (const key of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'location',
  'localStorage',
  'FileReader',
  'MutationObserver'
])
  global[key] = dom.window[key];
global.getComputedStyle = dom.window.getComputedStyle;
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.IS_REACT_ACT_ENVIRONMENT = true;
require.extensions['.css'] = () => {};
const file = path.resolve(
  'src/pages/tools/career/business-card-maker/index.tsx'
);
const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true
  }
}).outputText;
const Module = require('module');
const mod = new Module(file, module);
mod.filename = file;
mod.paths = Module._nodeModulePaths(path.dirname(file));
mod._compile(source, file);
const React = require('react');
const {
  render,
  screen,
  fireEvent,
  cleanup,
  act
} = require('@testing-library/react');
const assert = require('node:assert/strict');
(async () => {
  render(React.createElement(mod.exports.default));
  fireEvent.change(screen.getByLabelText('Full name'), {
    target: { value: 'Alex Morgan' }
  });
  fireEvent.click(screen.getByRole('tab', { name: 'Design' }));
  fireEvent.click(screen.getByRole('button', { name: /Lavender studio/ }));
  assert(document.querySelector('article.business-card-theme-lavender'));
  assert(
    document.querySelector('[data-card-element="name"]').textContent ===
      'Alex Morgan'
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Duplicate', exact: true })
  );
  assert(
    JSON.parse(localStorage.getItem('ihavesomework-business-card')).cards
      .length === 2
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Back', exact: true }));
  fireEvent.change(screen.getByLabelText('Back of card'), {
    target: { value: 'Let us connect' }
  });
  assert(
    document.querySelector('[data-card-element="backText"]').textContent ===
      'Let us connect'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Clean preview' }));
  assert(!document.querySelector('.business-card-resize-handle'));
  assert(!document.querySelector('.business-card-guides'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
  const saved = JSON.parse(localStorage.getItem('ihavesomework-business-card'));
  assert.deepEqual(
    saved.cards.find((c) => c.id === saved.active).elementLayout,
    {}
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  cleanup();
  console.log(
    'PASS: editor tabs, template application, content preservation, duplication, back editing, clean preview and reset layout.'
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
