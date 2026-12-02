// SPDX-License-Identifier: Apache-2.0
// import follows a notebook's Jupyter Book cell tags (remove-* left out, hide-* folded into expandables)
// and writes a Markdown cell's attachment images beside -o; --all-cells reads every cell as written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notebook-tags-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const said = (text) => [{ output_type: 'stream', name: 'stdout', text }];
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: '# Tags' },
    { cell_type: 'code', metadata: { tags: ['remove-cell'] }, source: 'secret()', outputs: said('secret out\n') },
    { cell_type: 'code', metadata: { tags: ['hide-input'] }, source: 'shown()', outputs: said('kept\n') },
    { cell_type: 'code', metadata: { tags: ['remove-output'] }, source: 'quiet()', outputs: said('noisy\n') },
    { cell_type: 'markdown', metadata: {}, source: '![plot](attachment:plot.png)', attachments: { 'plot.png': { 'image/png': PNG } } },
    { cell_type: 'code', metadata: { jupyter: { outputs_hidden: true } }, source: 'fold()', outputs: said('folded\n') },
  ],
};
const file = path.join(tmp, 'tags.ipynb');
fs.writeFileSync(file, JSON.stringify(notebook));
const words = (doc) => JSON.stringify(doc);

test('tagged cells: remove-cell absent, hide-input as "Show code" with its output, remove-output without one, the attachment beside -o', async () => {
  const out = path.join(tmp, 'out', 'tags.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'expandable', 'terminal', 'code', 'image', 'code', 'expandable']);
  assert.equal(words(doc).includes('secret'), false);
  assert.deepEqual(doc.blocks[1], { type: 'expandable', summary: 'Show code', open: false, blocks: [{ type: 'code', lang: 'python', value: 'shown()' }] });
  assert.equal(doc.blocks[2].children[0].value, 'kept');
  assert.deepEqual(doc.blocks[3], { type: 'code', lang: 'python', value: 'quiet()' });
  assert.equal(words(doc).includes('noisy'), false);
  assert.equal(doc.blocks[4].src, 'tags-cell-5-plot.png');
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'tags-cell-5-plot.png')), Buffer.from(PNG, 'base64'));
  assert.equal(doc.blocks[6].summary, 'Show output');
  assert.equal(doc.blocks[6].blocks[0].children[0].value, 'folded');
  const notice = JSON.parse(r.stdout).notices.filter((n) => n.code === 'notebook_tags_followed');
  assert.equal(notice.length, 1);
  assert.deepEqual({ ...notice[0], fix: undefined }, { code: 'notebook_tags_followed', path: '/blocks', 'remove-cell': 1, 'hide-input': 1, 'remove-output': 1, 'hide-output': 1, fix: undefined });
});

test('on stdout the attachment stays in the doc as a data:image URL', async () => {
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.blocks.find((b) => b.type === 'image').src, `data:image/png;base64,${PNG}`);
});

test('--all-cells reads every cell as written: no expandables, every source and output kept, no tags notice', async () => {
  const r = await call(['import', file, '--all-cells', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { doc, notices } = JSON.parse(r.stdout);
  assert.equal(doc.blocks.some((b) => b.type === 'expandable'), false);
  for (const kept of ['secret()', 'secret out', 'shown()', 'kept', 'quiet()', 'noisy', 'fold()', 'folded']) assert.ok(words(doc).includes(kept), kept);
  assert.equal(notices.some((n) => n.code === 'notebook_tags_followed'), false);
});
