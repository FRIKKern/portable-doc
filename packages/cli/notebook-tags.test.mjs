// SPDX-License-Identifier: Apache-2.0
// import honours a notebook's Jupyter Book cell tags (remove-* left out, hide-* folded into an
// expandable) and writes a Markdown cell's attached image beside -o; --all-cells reads every cell.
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
const stream = (text) => ({ output_type: 'stream', name: 'stdout', text });
const code = (source, tags, outputs = []) => ({ cell_type: 'code', metadata: tags ? { tags } : {}, execution_count: 1, source, outputs });
const notebook = (cells) => ({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python' } }, cells });
const tagged = notebook([
  { cell_type: 'markdown', metadata: {}, source: ['# Tagged\n', '\n', '![a plot](attachment:plot.png)\n'], attachments: { 'plot.png': { 'image/png': PNG } } },
  code('secret()', ['remove-cell'], [stream('hidden\n')]),
  code('make()', ['hide-input'], [stream('made\n')]),
  code('noisy()', ['remove-output'], [stream('noise\n')]),
]);
const file = path.join(tmp, 'tags.ipynb');
fs.writeFileSync(file, JSON.stringify(tagged));
const all = (blocks) => blocks.flatMap((b) => [b, ...all(b.children ?? b.blocks ?? [])]);
const terminalText = (b) => b.children[0].value;

test('remove-cell, hide-input and remove-output are honoured, and the attached image is written beside -o', async () => {
  const out = path.join(tmp, 'out', 'tags.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(JSON.stringify(doc).includes('secret()'), false);
  assert.equal(JSON.stringify(doc).includes('hidden'), false);
  const fold = doc.blocks.find((b) => b.type === 'expandable');
  assert.equal(fold.summary, 'Show code');
  assert.deepEqual(fold.blocks, [{ type: 'code', lang: 'python', value: 'make()' }]);
  const terminals = doc.blocks.filter((b) => b.type === 'terminal').map(terminalText);
  assert.deepEqual(terminals, ['made']);
  assert.ok(doc.blocks.some((b) => b.type === 'code' && b.value === 'noisy()'));
  const image = all(doc.blocks).find((b) => b.type === 'image');
  assert.equal(image.src, './tags-cell-1-plot.png');
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'tags-cell-1-plot.png')), Buffer.from(PNG, 'base64'));
  assert.match(r.stderr, /notebook_cell_tags at \/blocks: 1 cells removed, 1 outputs removed, 1 inputs folded under Show code/);
});

test('--all-cells reads every cell as written, with no notice of tags', async () => {
  const r = await call(['import', file, '--all-cells']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.blocks.some((b) => b.type === 'expandable'), false);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'code').map((b) => b.value), ['secret()', 'make()', 'noisy()']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'terminal').map(terminalText), ['hidden', 'made', 'noise']);
  assert.doesNotMatch(r.stderr, /notebook_cell_tags/);
});

test('on stdout the attached image stays in the doc as a data:image URL', async () => {
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  const image = all(JSON.parse(r.stdout).blocks).find((b) => b.type === 'image');
  assert.equal(image.src, `data:image/png;base64,${PNG}`);
});

test('hide-output folds the outputs into "Show output", and the older jupyter.source_hidden folds the code', async () => {
  const older = { ...code('quiet()', null, [stream('shh\n')]), metadata: { jupyter: { source_hidden: true } } };
  const nb = path.join(tmp, 'fold.ipynb');
  fs.writeFileSync(nb, JSON.stringify(notebook([code('loud()', ['hide-output'], [stream('out\n')]), older])));
  const r = await call(['import', nb]);
  assert.equal(r.status, 0, r.stderr);
  const blocks = JSON.parse(r.stdout).blocks;
  assert.deepEqual(blocks.map((b) => b.type), ['code', 'expandable', 'expandable', 'terminal']);
  assert.equal(blocks[1].summary, 'Show output');
  assert.equal(terminalText(blocks[1].blocks[0]), 'out');
  assert.equal(blocks[2].summary, 'Show code');
  assert.equal(blocks[2].blocks[0].value, 'quiet()');
  assert.equal(terminalText(blocks[3]), 'shh');
});
