// SPDX-License-Identifier: Apache-2.0
// render --format ipynb writes a doc as a Jupyter notebook: prose as Markdown cells, code in the
// notebook's language as code cells, other code fenced in Markdown; import reads it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { main } from './index.js';
import { mainLanguage, toNotebook } from './notebook-export.js';
import { readNotebook } from './notebook-read.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notebook-export-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const lines = (s) => Array.isArray(s) && s.every((l, i) => typeof l === 'string' && (i === s.length - 1 || l.endsWith('\n')));
/** What is wrong with `nb` as an nbformat 4.5 notebook, as a list of plain lines; none when it is one. */
function shapeErrors(nb) {
  const errors = [];
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (nb.nbformat !== 4) errors.push('nbformat is not 4');
  if (!Number.isInteger(nb.nbformat_minor) || nb.nbformat_minor < 5) errors.push('nbformat_minor is not 5 or more');
  if (!isMap(nb.metadata)) errors.push('metadata is not an object');
  else if (typeof nb.metadata.kernelspec?.name !== 'string' || typeof nb.metadata.kernelspec?.display_name !== 'string') errors.push('kernelspec lacks name or display_name');
  if (!Array.isArray(nb.cells)) return [...errors, 'cells is not a list'];
  const ids = new Set();
  nb.cells.forEach((c, i) => {
    if (!ID.test(c.id ?? '') || ids.has(c.id)) errors.push(`cell ${i}: id ${c.id} is not a unique nbformat id`);
    ids.add(c.id);
    if (!isMap(c.metadata)) errors.push(`cell ${i}: metadata is not an object`);
    if (!lines(c.source)) errors.push(`cell ${i}: source is not a list of lines`);
    const keys = { markdown: ['cell_type', 'id', 'metadata', 'source'], code: ['cell_type', 'execution_count', 'id', 'metadata', 'outputs', 'source'] }[c.cell_type];
    if (!keys) errors.push(`cell ${i}: cell_type ${c.cell_type}`);
    else if (JSON.stringify(Object.keys(c).sort()) !== JSON.stringify(keys)) errors.push(`cell ${i}: keys ${Object.keys(c)}`);
    if (c.cell_type === 'code' && (!Array.isArray(c.outputs) || !(c.execution_count === null || Number.isInteger(c.execution_count)))) errors.push(`cell ${i}: outputs or execution_count`);
  });
  return errors;
}

const tutorial = {
  title: 'Tides',
  blocks: [
    { type: 'heading', id: 'intro', level: 1, text: 'Tides' },
    { type: 'paragraph', id: 'why', text: 'The tide turns at noon.' },
    { type: 'code', id: 'setup', lang: 'python', value: 'import math\nprint(math.pi)\n' },
    { type: 'paragraph', text: 'Install the tool first:' },
    { type: 'code', lang: 'bash', value: 'pip install tides' },
    { type: 'paragraph', text: 'Then run it again.' },
  ],
};
const docFile = path.join(tmp, 'tides.json');
fs.writeFileSync(docFile, JSON.stringify(tutorial));
const joined = (cell) => cell.source.join('').replace(/\n+$/, '');

test('a doc exports five cells: prose and the bash fence as Markdown, the python as a code cell with no outputs', async () => {
  const r = await call(['render', docFile, '--format', 'ipynb']);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(r.stdout);
  assert.deepEqual(shapeErrors(nb), []);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown', 'markdown', 'markdown']);
  assert.equal(joined(nb.cells[0]), '# Tides\n\nThe tide turns at noon.');
  assert.deepEqual(nb.cells[1].source, ['import math\n', 'print(math.pi)']);
  assert.deepEqual([nb.cells[1].outputs, nb.cells[1].execution_count], [[], null]);
  assert.equal(joined(nb.cells[3]), '```bash\npip install tides\n```');
  assert.deepEqual(nb.cells.map((c) => c.id), ['intro', 'setup', 'cell-3', 'cell-4', 'cell-5']);
  assert.deepEqual(nb.metadata, { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python', file_extension: '.py' }, title: 'Tides' });
  // Import reads the notebook back to the same blocks.
  const back = readNotebook(r.stdout);
  assert.deepEqual(back.doc.blocks.map((b) => b.type), tutorial.blocks.map((b) => b.type));
  assert.deepEqual(back.doc.blocks.filter((b) => b.type === 'code').map((b) => [b.lang, b.value]), [['python', 'import math\nprint(math.pi)'], ['bash', 'pip install tides']]);
  assert.equal(toPlainText(back.doc.blocks), toPlainText(tutorial.blocks));
  assert.equal(back.doc.title, 'Tides');
});

test('a second export gives the same notebook, ids and all', async () => {
  const [a, b] = [await call(['render', docFile, '--format', 'ipynb']), await call(['render', docFile, '--format', 'ipynb'])];
  assert.equal(a.stdout, b.stdout);
  const out = path.join(tmp, 'tides.ipynb');
  assert.equal((await call(['render', docFile, '--format', 'ipynb', '-o', out])).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), a.stdout);
});

// The notebook notebook-import.test.mjs imports, its outputs aside.
const notebook = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['hi\n'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['ZeroDivisionError: division by zero'] }] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [] },
  ],
};
const sources = (cells) => cells.map((c) => [c.cell_type, (Array.isArray(c.source) ? c.source.join('') : c.source).replace(/\n+$/, '')]);

test('a notebook imported and exported again gives the same cells, outputs aside', async () => {
  const bare = { ...notebook, cells: notebook.cells.map((c) => (c.cell_type === 'code' ? { ...c, outputs: [] } : c)) };
  for (const [name, nb] of [['bare', bare], ['outputs', notebook]]) {
    fs.writeFileSync(path.join(tmp, `${name}.ipynb`), JSON.stringify(nb));
    const doc = path.join(tmp, `${name}.json`);
    assert.equal((await call(['import', path.join(tmp, `${name}.ipynb`), '-o', doc])).status, 0);
    const r = await call(['render', doc, '--format', 'ipynb']);
    assert.equal(r.status, 0, r.stderr);
    const cells = JSON.parse(r.stdout).cells;
    assert.deepEqual(shapeErrors(JSON.parse(r.stdout)), []);
    // Outputs import as blocks of their own, so with them the code cells alone match.
    if (name === 'bare') assert.deepEqual(sources(cells), sources(nb.cells));
    else assert.deepEqual(sources(cells.filter((c) => c.cell_type === 'code')), sources(nb.cells.filter((c) => c.cell_type === 'code')));
  }
});

test('--language picks the code cells, else the most common code language does, else python', async () => {
  const doc = { blocks: [{ type: 'code', lang: 'r', value: 'x <- 1' }, { type: 'code', lang: 'py', value: 'x = 1' }, { type: 'code', lang: 'R', value: 'print(x)' }] };
  assert.equal(mainLanguage(doc), 'r');
  assert.equal(mainLanguage({ blocks: [{ type: 'paragraph', text: 'No code.' }] }), 'python');
  const r = toNotebook(doc);
  assert.deepEqual(r.cells.map((c) => c.cell_type), ['code', 'markdown', 'code']);
  assert.equal(r.metadata.kernelspec.name, 'ir');
  const py = toNotebook(doc, { language: 'python' });
  assert.deepEqual(py.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown']);
  assert.equal(joined(py.cells[1]), 'x = 1');
  const bad = await call(['render', docFile, '--language', 'python']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--language is for --format ipynb/);
});
