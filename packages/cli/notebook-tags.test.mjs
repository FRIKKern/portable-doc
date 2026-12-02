// SPDX-License-Identifier: Apache-2.0
// import honours a notebook's Jupyter Book cell tags (remove-cell, hide-input, remove-output, …) and
// writes a Markdown cell's attachment: image beside -o; --all-cells ignores the tags.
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
const said = (text) => ({ output_type: 'stream', name: 'stdout', text });
const code = (source, tags, outputs) => ({ cell_type: 'code', metadata: tags ? { tags } : {}, execution_count: 1, source, outputs });
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: '# Tagged' },
    code('secret = 1', ['remove-cell'], [said('gone\n')]),
    code('print("shown")', ['hide-input'], [said('shown\n')]),
    code('print("quiet")', ['remove-output'], [said('quiet\n')]),
    { cell_type: 'markdown', metadata: {}, source: '![A plot](attachment:plot.png)', attachments: { 'plot.png': { 'image/png': PNG } } },
  ],
};
const file = path.join(tmp, 'nb.ipynb');
fs.writeFileSync(file, JSON.stringify(notebook));

test('tags honoured: remove-cell absent, hide-input as "Show code" with its output, remove-output without one, the attachment beside -o', async () => {
  const out = path.join(tmp, 'out', 'nb.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'expandable', 'terminal', 'code', 'image']);
  assert.equal(JSON.stringify(doc).includes('secret'), false);
  assert.equal(JSON.stringify(doc).includes('gone'), false);
  assert.deepEqual(doc.blocks[1], { type: 'expandable', summary: 'Show code', blocks: [{ type: 'code', lang: 'python', value: 'print("shown")' }] });
  assert.equal(doc.blocks[2].children[0].value, 'shown');
  assert.deepEqual(doc.blocks[3], { type: 'code', lang: 'python', value: 'print("quiet")' });
  assert.equal(JSON.stringify(doc).includes('"quiet"'), false);
  assert.equal(doc.blocks[4].src, './nb-cell-5-plot.png');
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'nb-cell-5-plot.png')), Buffer.from(PNG, 'base64'));
  assert.match(r.stderr, /notebook_cell_tags at \/blocks: remove-cell 1, remove-output 1, hide-input 1 honoured/);
});

test('hide-output folds the outputs into "Show output"; the old jupyter.source_hidden counts as hide-input', async () => {
  const nb = { ...notebook, cells: [{ ...code('print(2)', ['hide-output'], [said('2\n')]) }, { ...code('x = 3', null, []), metadata: { jupyter: { source_hidden: true } } }] };
  const one = path.join(tmp, 'hide.ipynb');
  fs.writeFileSync(one, JSON.stringify(nb));
  const r = await call(['import', one]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.map((b) => [b.type, b.summary]), [['code', undefined], ['expandable', 'Show output'], ['expandable', 'Show code']]);
  assert.equal(doc.blocks[1].blocks[0].children[0].value, '2');
});

test('on stdout the attachment stays in the doc as a data:image', async () => {
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  const image = JSON.parse(r.stdout).blocks.find((b) => b.type === 'image');
  assert.equal(image.src, `data:image/png;base64,${PNG}`);
});

test('--all-cells keeps every cell as written, with no tag notice', async () => {
  const r = await call(['import', file, '--all-cells']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'code', 'terminal', 'code', 'terminal', 'code', 'terminal', 'image']);
  assert.equal(doc.blocks[1].value, 'secret = 1');
  assert.doesNotMatch(r.stderr, /notebook_cell_tags/);
});
