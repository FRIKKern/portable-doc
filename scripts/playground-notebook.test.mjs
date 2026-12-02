// The playground's notebook way in: an .ipynb file opened or dropped is the doc `portable-doc import`
// makes of it, its image outputs inline as data:image URLs, its notices in the status line; a file
// that is not a notebook gives the command line's message, and the bundle has no Node built-in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { readNotebook as readForCli } from '../packages/cli/notebook-import.js';
import { readNotebook } from '../packages/cli/notebook-read.js';
import { bundlePlayground } from './playground/build.mjs';
import { NOTEBOOK_IMAGE_BYTES, docFromNotebook } from './playground/outputs.js';
import { WAYS_IN, enter } from './playground/ways-in.js';

// A 1x1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['\u001b[32mhi\u001b[0m\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: 'plot()', outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': `${PNG.slice(0, 40)}\n${PNG.slice(40)}`, 'text/plain': '<Figure>' } }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'table()', outputs: [{ output_type: 'execute_result', metadata: {}, data: { 'text/html': '<table></table>', 'text/plain': 'a table' } }] },
  ],
};
const TEXT = JSON.stringify(NOTEBOOK);
const STATUS = 'Opened sales.ipynb. Made a doc of 8 blocks from the notebook. 1 notice, the first notebook_html_left_out in cell 4.';

test('an .ipynb file goes in as the doc the command line imports, the PNG output a data:image image block', async () => {
  const taken = await WAYS_IN.file(new File([TEXT], 'sales.ipynb'));
  assert.equal(taken.status, STATUS);
  const doc = JSON.parse(taken.text);
  const cli = readForCli(TEXT, { images: 'sales' }).doc;
  assert.equal(doc.title, 'Sales report');
  assert.equal(doc.blocks.length, cli.blocks.length);
  doc.blocks.forEach((block, i) => {
    if (block.type !== 'image') return assert.deepEqual(block, cli.blocks[i], `block ${i} as the command line makes it`);
    assert.deepEqual(block, { type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'Output of cell 3' });
    assert.deepEqual(cli.blocks[i], { type: 'image', src: 'sales-cell-3.png', alt: 'Output of cell 3' });
  });
  assert.deepEqual(doc, readNotebook(TEXT, { inline: NOTEBOOK_IMAGE_BYTES }).doc);
  assert.equal((await WAYS_IN.file(new File([TEXT], 'Sales.IPYNB'))).text, taken.text, 'the extension in any case');
});

test('an image output over NOTEBOOK_IMAGE_BYTES is left out with a notice; one at the cap stays', () => {
  const sized = (bytes) => JSON.stringify({ ...NOTEBOOK, cells: [{ cell_type: 'code', metadata: {}, source: '', outputs: [{ output_type: 'display_data', data: { 'image/png': Buffer.alloc(bytes, 7).toString('base64') } }] }] });
  const over = docFromNotebook(sized(NOTEBOOK_IMAGE_BYTES + 1));
  assert.deepEqual(JSON.parse(over.text).blocks, []);
  assert.deepEqual(over.notices, [{ code: 'notebook_image_too_big', cell: 1, path: '/blocks/0', bytes: NOTEBOOK_IMAGE_BYTES + 1, max: NOTEBOOK_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' }]);
  const at = docFromNotebook(sized(NOTEBOOK_IMAGE_BYTES));
  assert.deepEqual(at.notices, []);
  assert.equal(JSON.parse(at.text).blocks[0].type, 'image');
  assert.match(docFromNotebook(sized(NOTEBOOK_IMAGE_BYTES), 1_000).error, /^The notebook makes a doc too big for the editor/);
});

test('a file that is not a notebook gives the command line message and the doc stays', async () => {
  const old = await enter('file', new File([JSON.stringify({ nbformat: 3, worksheets: [] })], 'old.ipynb'), 'kept');
  assert.equal(old.entered, false);
  assert.equal(old.text, 'kept');
  assert.equal(old.status, `old.ipynb: ${readForCli('{"nbformat":3}').failure.message}. The editor still holds your doc.`);
  assert.match(old.status, /nbformat 3, needs 4 or later/);
  assert.equal((await enter('file', new File(['# not json'], 'notes.ipynb'), 'kept')).status, 'notes.ipynb: not a Jupyter notebook: the file is not JSON. The editor still holds your doc.');
});

test('the reader the playground bundles imports no Node built-in, and the bundle has none', () => {
  const source = fs.readFileSync(new URL('../packages/cli/notebook-read.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\./);
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  const bundle = bundlePlayground().toString('utf8');
  assert.ok(bundle.includes('notebook_image_too_big'), 'the notebook reader is in the bundle');
});

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('an .ipynb dropped on the editor of the bundled page goes in with its status, and Open file takes .ipynb', async () => {
  const bundle = bundlePlayground().toString('utf8');
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'tiny', group: 'Block types', label: 'A tiny doc', doc: { blocks: [{ type: 'divider' }] } }]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundle);
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(area, () => 'the editor');
  assert.match(document.querySelector('input[type="file"]').getAttribute('accept'), /\.ipynb/);
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [new File([TEXT], 'sales.ipynb')], types: ['Files'] } });
  area().dispatchEvent(drop);
  const status = () => document.querySelector('.pg-status').textContent;
  await until(() => status() === STATUS, () => `the notebook status, not "${status()}"`);
  assert.equal(area().value, (await WAYS_IN.file(new File([TEXT], 'sales.ipynb'))).text);
});
