// SPDX-License-Identifier: Apache-2.0
// render --format ipynb writes a doc as a Jupyter notebook: prose as Markdown cells, code in the
// notebook's language as code cells, other code fenced in Markdown; ids stable; import reads it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { toNotebook } from './notebook-export.js';
import { readNotebook } from './notebook-read.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-ipynb-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// The shape nbformat 4.5 asks of a notebook, the parts this writer fills.
function assertNotebook(nb) {
  assert.equal(nb.nbformat, 4);
  assert.ok(nb.nbformat_minor >= 5);
  assert.equal(typeof nb.metadata.kernelspec.name, 'string');
  assert.equal(typeof nb.metadata.kernelspec.display_name, 'string');
  assert.equal(typeof nb.metadata.language_info.name, 'string');
  assert.ok(Array.isArray(nb.cells));
  const ids = nb.cells.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'cell ids are unique');
  for (const c of nb.cells) {
    assert.match(c.id, /^[a-zA-Z0-9_-]{1,64}$/);
    assert.ok(['markdown', 'code'].includes(c.cell_type), c.cell_type);
    assert.deepEqual(c.metadata, {});
    assert.ok(Array.isArray(c.source) && c.source.every((l) => typeof l === 'string'));
    c.source.forEach((l, i) => assert.equal(l.endsWith('\n'), i < c.source.length - 1, JSON.stringify(c.source)));
    if (c.cell_type === 'code') {
      assert.equal(c.execution_count, null);
      assert.ok(Array.isArray(c.outputs));
    } else assert.equal('outputs' in c, false);
  }
}

const tutorial = {
  title: 'Tutorial',
  blocks: [
    { type: 'heading', level: 1, text: 'Tutorial', id: 'intro' },
    { type: 'paragraph', text: 'First we set up.' },
    { type: 'code', lang: 'python', value: 'x = 1\nprint(x)' },
    { type: 'paragraph', text: 'Then, in a shell:' },
    { type: 'code', lang: 'bash', value: 'ls' },
    { type: 'paragraph', text: 'That is all.' },
  ],
};
const file = path.join(tmp, 'tutorial.json');
fs.writeFileSync(file, JSON.stringify(tutorial));

test('a doc exports five cells: prose as Markdown, python as code, bash fenced in Markdown; a valid nbformat 4 notebook', async () => {
  const r = await call(['render', file, '--format', 'ipynb']);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(r.stdout);
  assertNotebook(nb);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown', 'markdown', 'markdown']);
  assert.deepEqual(nb.cells.map((c) => c.source.join('')), ['# Tutorial\n\nFirst we set up.', 'x = 1\nprint(x)', 'Then, in a shell:', '```bash\nls\n```', 'That is all.']);
  assert.deepEqual(nb.cells[1].source, ['x = 1\n', 'print(x)']);
  assert.deepEqual(nb.cells[1].outputs, []);
  assert.equal(nb.cells[0].id, 'intro');
  assert.deepEqual(nb.metadata.kernelspec, { name: 'python3', display_name: 'Python 3', language: 'python' });
  assert.equal(nb.metadata.language_info.name, 'python');
  assert.equal(nb.metadata.title, 'Tutorial');
});

test('cell ids are stable across two runs, and --language bash makes the bash block the code cell', async () => {
  const one = await call(['render', file, '--format', 'ipynb']);
  const two = await call(['render', file, '--format', 'ipynb']);
  assert.equal(one.stdout, two.stdout);
  const bash = JSON.parse((await call(['render', file, '--format', 'ipynb', '--language', 'bash'])).stdout);
  assertNotebook(bash);
  assert.deepEqual(bash.cells.map((c) => c.cell_type), ['markdown', 'markdown', 'markdown', 'code', 'markdown']);
  assert.equal(bash.cells[1].source.join(''), '```python\nx = 1\nprint(x)\n```');
  assert.equal(bash.metadata.kernelspec.language, 'bash');
  const wrong = await call(['render', file, '--language', 'python']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--language is for --format ipynb/);
});

// notebook-import.test.mjs's notebook, its image output aside.
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['\u001b[32mhi\u001b[0m\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31mZeroDivisionError\u001b[0m: division by zero'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [] },
  ],
};

test('a notebook imported and exported again gives the same cells, outputs aside', () => {
  const { doc } = readNotebook(JSON.stringify(notebook));
  const nb = JSON.parse(toNotebook(doc));
  assertNotebook(nb);
  const text = (s) => (Array.isArray(s) ? s.join('') : s).replace(/\n+$/, '');
  assert.deepEqual(nb.cells.map((c) => [c.cell_type, text(c.source)]), notebook.cells.map((c) => [c.cell_type, text(c.source)]));
  assert.deepEqual(nb.cells[1].outputs, [{ output_type: 'stream', name: 'stdout', text: ['hi\n'] }]);
  assert.equal(nb.metadata.title, 'Sales report');
  // And back: import reads the export as the same blocks.
  assert.deepEqual(readNotebook(toNotebook(doc)).doc.blocks.map((b) => b.type), doc.blocks.map((b) => b.type));
});
