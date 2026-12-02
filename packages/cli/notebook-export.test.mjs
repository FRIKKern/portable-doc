// SPDX-License-Identifier: Apache-2.0
// render --format ipynb writes a doc as a Jupyter notebook: prose as Markdown cells, the notebook
// language's code as code cells with no outputs, other code fenced, ids stable, import reads it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notebook-export-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (cell) => cell.source.join('');

// The shape nbformat 4.5 asks of a notebook and its cells, as plain checks.
function assertNotebook(nb) {
  assert.equal(nb.nbformat, 4);
  assert.ok(nb.nbformat_minor >= 5);
  assert.equal(typeof nb.metadata.kernelspec.name, 'string');
  assert.equal(typeof nb.metadata.kernelspec.display_name, 'string');
  assert.equal(typeof nb.metadata.language_info.name, 'string');
  const ids = new Set();
  for (const c of nb.cells) {
    assert.match(c.id, /^[a-zA-Z0-9_-]{1,64}$/);
    assert.ok(!ids.has(c.id), `id ${c.id} twice`);
    ids.add(c.id);
    assert.deepEqual(c.metadata, {});
    assert.ok(Array.isArray(c.source) && c.source.every((l) => typeof l === 'string'));
    c.source.forEach((l, i) => assert.equal(l.endsWith('\n'), i < c.source.length - 1, JSON.stringify(c.source)));
    if (c.cell_type === 'code') {
      assert.deepEqual(Object.keys(c).sort(), ['cell_type', 'execution_count', 'id', 'metadata', 'outputs', 'source']);
      assert.equal(c.execution_count, null);
      assert.deepEqual(c.outputs, []);
    } else {
      assert.equal(c.cell_type, 'markdown');
      assert.deepEqual(Object.keys(c).sort(), ['cell_type', 'id', 'metadata', 'source']);
    }
  }
}

const tutorial = {
  title: 'Plot sales',
  blocks: [
    { type: 'heading', id: 'intro', level: 1, text: 'Plot sales' },
    { type: 'paragraph', text: 'Read the sales file' },
    { type: 'paragraph', text: 'Then plot it' },
    { type: 'code', lang: 'python', value: 'import pandas as pd\ndf = pd.read_csv("sales.csv")' },
    { type: 'code', lang: 'bash', value: 'pip install pandas' },
    { type: 'paragraph', text: 'That is all' },
  ],
};
const tutorialFile = path.join(tmp, 'tutorial.json');
fs.writeFileSync(tutorialFile, JSON.stringify(tutorial));

test('a tutorial exports as prose cells and a python code cell, the bash fenced in Markdown', async () => {
  const r = await call(['render', tutorialFile, '--format', 'ipynb']);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(r.stdout);
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown', 'markdown']);
  assert.equal(text(nb.cells[0]), '# Plot sales\n\nRead the sales file\n\nThen plot it');
  assert.deepEqual(nb.cells[1].source, ['import pandas as pd\n', 'df = pd.read_csv("sales.csv")']);
  assert.equal(text(nb.cells[2]), '```bash\npip install pandas\n```');
  assert.equal(text(nb.cells[3]), 'That is all');
  assert.deepEqual(nb.cells.map((c) => c.id), ['intro', 'cell-3', 'cell-4', 'cell-5']);
  assert.deepEqual(nb.metadata.kernelspec, { name: 'python3', display_name: 'Python 3', language: 'python' });
  assert.equal(nb.metadata.language_info.name, 'python');
  assert.equal(nb.metadata.title, 'Plot sales');
});

test('two exports are the same bytes, and --language picks which code runs', async () => {
  const one = await call(['render', tutorialFile, '--format', 'ipynb']);
  const two = await call(['render', tutorialFile, '--format', 'ipynb']);
  assert.equal(one.stdout, two.stdout);
  const out = path.join(tmp, 'tutorial.ipynb');
  assert.equal((await call(['render', tutorialFile, '--format', 'ipynb', '--language', 'bash', '-o', out])).status, 0);
  const nb = JSON.parse(fs.readFileSync(out, 'utf8'));
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'markdown', 'code', 'markdown']);
  assert.equal(text(nb.cells[1]), '```python\nimport pandas as pd\ndf = pd.read_csv("sales.csv")\n```');
  assert.equal(nb.metadata.kernelspec.language, 'bash');
  const wrong = await call(['render', tutorialFile, '--language', 'bash']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--language is for --format ipynb/);
});

test('the most common code language is the notebook language by default', async () => {
  const file = path.join(tmp, 'r.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'code', lang: 'python', value: 'x = 1' }, { type: 'code', lang: 'r', value: 'x <- 1' }, { type: 'code', lang: 'R', value: 'y <- 2' }] }));
  const nb = JSON.parse((await call(['render', file, '--format', 'ipynb'])).stdout);
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'code']);
  assert.equal(nb.metadata.kernelspec.name, 'ir');
});

// notebook-import.test.mjs's notebook, outputs aside.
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

test('a notebook imported and exported again gives the same cells, and imports back to the same blocks', async () => {
  const file = path.join(tmp, 'report.ipynb');
  fs.writeFileSync(file, JSON.stringify(notebook));
  const doc = path.join(tmp, 'report.json');
  assert.equal((await call(['import', file, '-o', doc])).status, 0);
  const back = path.join(tmp, 'report-again.ipynb');
  const r = await call(['render', doc, '--format', 'ipynb', '-o', back]);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(fs.readFileSync(back, 'utf8'));
  assertNotebook(nb);
  const cells = (n) => n.cells.map((c) => [c.cell_type, (Array.isArray(c.source) ? c.source.join('') : c.source).replace(/\n+$/, '')]);
  assert.deepEqual(cells(nb), cells(notebook));
  assert.equal(nb.metadata.title, 'Sales report');
  const again = path.join(tmp, 'report-again.json');
  assert.equal((await call(['import', back, '-o', again])).status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(again, 'utf8')), JSON.parse(fs.readFileSync(doc, 'utf8')));
});
