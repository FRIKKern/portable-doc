// SPDX-License-Identifier: Apache-2.0
// render --format ipynb writes a doc as a Jupyter notebook: prose as Markdown cells, code in the
// notebook's language as code cells, other code fenced in Markdown; import reads it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { toNotebook } from './notebook-export.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notebook-export-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  title: 'Counting words',
  blocks: [
    { type: 'heading', level: 1, id: 'intro', text: 'Counting words' },
    { type: 'paragraph', id: 'why', text: 'This tutorial counts words.' },
    { type: 'code', id: 'count', lang: 'python', value: 'words = "a b c".split()\nprint(len(words))\n' },
    { type: 'paragraph', id: 'shell', text: 'The same in a shell:' },
    { type: 'code', id: 'wc', lang: 'bash', value: 'echo a b c | wc -w' },
    { type: 'paragraph', id: 'done', text: 'Both print 3.' },
  ],
};

// The shape nbformat 4's schema asks of a notebook and its cells (4.5: each cell has an id).
function assertNotebook(nb) {
  assert.equal(nb.nbformat, 4);
  assert.ok(Number.isInteger(nb.nbformat_minor) && nb.nbformat_minor >= 5);
  assert.equal(typeof nb.metadata, 'object');
  assert.equal(typeof nb.metadata.kernelspec.name, 'string');
  assert.equal(typeof nb.metadata.kernelspec.display_name, 'string');
  assert.equal(typeof nb.metadata.language_info.name, 'string');
  assert.ok(Array.isArray(nb.cells));
  const ids = new Set();
  for (const c of nb.cells) {
    assert.match(c.id, /^[a-zA-Z0-9-_]{1,64}$/);
    assert.ok(!ids.has(c.id), `cell id ${c.id} twice`);
    ids.add(c.id);
    assert.equal(typeof c.metadata, 'object');
    assert.ok(Array.isArray(c.source) && c.source.every((l) => typeof l === 'string'));
    c.source.slice(0, -1).forEach((l) => assert.ok(l.endsWith('\n'), 'each line but the last ends in its newline'));
    assert.ok(['markdown', 'code'].includes(c.cell_type));
    if (c.cell_type === 'code') {
      assert.equal(c.execution_count, null);
      assert.deepEqual(c.outputs, []);
      assert.deepEqual(Object.keys(c).sort(), ['cell_type', 'execution_count', 'id', 'metadata', 'outputs', 'source']);
    } else assert.deepEqual(Object.keys(c).sort(), ['cell_type', 'id', 'metadata', 'source']);
  }
}

test('a doc renders as five cells: prose in Markdown, python as a code cell, bash fenced in Markdown', async () => {
  const file = path.join(tmp, 'words.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = await call(['render', file, '--format', 'ipynb']);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(r.stdout);
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown', 'markdown', 'markdown']);
  assert.deepEqual(nb.cells[0].source, ['# Counting words\n', '\n', 'This tutorial counts words.']);
  assert.deepEqual(nb.cells[1].source, ['words = "a b c".split()\n', 'print(len(words))']);
  assert.equal(nb.cells[3].source.join(''), '```bash\necho a b c | wc -w\n```');
  assert.deepEqual(nb.cells.map((c) => c.id), ['intro', 'count', 'shell', 'wc', 'done']);
  assert.equal(nb.metadata.kernelspec.language, 'python');
  assert.equal(nb.metadata.title, 'Counting words');
});

test('cell ids are the same on a second export, and from the index when blocks have none', async () => {
  const bare = { blocks: doc.blocks.map(({ id, ...b }) => b) };
  assert.deepEqual(toNotebook(bare), toNotebook(bare));
  assert.deepEqual(toNotebook(bare).cells.map((c) => c.id), ['cell-0', 'cell-2', 'cell-3', 'cell-4', 'cell-5']);
  assert.deepEqual(toNotebook(doc), toNotebook(JSON.parse(JSON.stringify(doc))));
});

test('--language picks the code cells: bash makes the bash block the one code cell', async () => {
  const nb = toNotebook(doc, { language: 'bash' });
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'markdown', 'markdown', 'code', 'markdown']);
  assert.equal(nb.metadata.kernelspec.language, 'bash');
  const bad = await call(['render', '--format', 'markdown', '--language', 'r']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--language is for --format ipynb/);
});

test("import-notebook's notebook, outputs aside, imports and exports to the same cells, and reads back to the same blocks", async () => {
  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
      { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [] },
      { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [] },
      { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [] },
    ],
  };
  const file = path.join(tmp, 'report.ipynb');
  fs.writeFileSync(file, JSON.stringify(notebook));
  const imported = await call(['import', file, '-o', path.join(tmp, 'report.json')]);
  assert.equal(imported.status, 0, imported.stderr);
  const r = await call(['render', path.join(tmp, 'report.json'), '--format', 'ipynb', '-o', path.join(tmp, 'again.ipynb')]);
  assert.equal(r.status, 0, r.stderr);
  const again = JSON.parse(fs.readFileSync(path.join(tmp, 'again.ipynb'), 'utf8'));
  assertNotebook(again);
  const cells = (nb) => nb.cells.map((c) => [c.cell_type, (Array.isArray(c.source) ? c.source.join('') : c.source).replace(/\n+$/, '')]);
  assert.deepEqual(cells(again), cells(notebook));
  const back = await call(['import', path.join(tmp, 'again.ipynb')]);
  assert.equal(back.status, 0, back.stderr);
  assert.deepEqual(JSON.parse(back.stdout), JSON.parse(fs.readFileSync(path.join(tmp, 'report.json'), 'utf8')));
});
