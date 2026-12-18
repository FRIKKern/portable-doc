// SPDX-License-Identifier: Apache-2.0
// render --format ipynb writes a doc as a Jupyter notebook: prose as Markdown cells, code in the
// notebook's language as code cells, other code fenced; ids stable; import reads it back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { readNotebook } from './notebook-import.js';
import { toNotebook } from './notebook-export.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-ipynb-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Tutorial',
  blocks: [
    { type: 'heading', id: 'intro', level: 1, content: text('Tutorial') },
    { type: 'paragraph', content: text('First we load it.') },
    { type: 'paragraph', content: text('Then we sum it.') },
    { type: 'code', id: 'load', lang: 'python', value: 'rows = load()\ntotal = sum(rows)\n' },
    { type: 'code', lang: 'bash', value: 'pip install rows' },
    { type: 'paragraph', content: text('Done.') },
  ],
};
const file = path.join(tmp, 'tutorial.json');
fs.writeFileSync(file, JSON.stringify(doc));

/** What is wrong with `nb` as an nbformat 4.5 notebook, one line each: the shape nbformat's schema asks for. */
function shapeProblems(nb) {
  const out = [];
  if (nb.nbformat !== 4 || !Number.isInteger(nb.nbformat_minor) || nb.nbformat_minor < 5) out.push('nbformat 4.5 or later');
  if (typeof nb.metadata?.kernelspec?.name !== 'string' || typeof nb.metadata?.kernelspec?.display_name !== 'string') out.push('kernelspec name and display_name');
  if (typeof nb.metadata?.language_info?.name !== 'string') out.push('language_info name');
  if (!Array.isArray(nb.cells)) return [...out, 'cells'];
  const ids = new Set();
  nb.cells.forEach((c, i) => {
    if (!['markdown', 'code', 'raw'].includes(c.cell_type)) out.push(`cell ${i} type`);
    if (typeof c.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(c.id) || ids.has(c.id)) out.push(`cell ${i} id`);
    ids.add(c.id);
    if (typeof c.metadata !== 'object' || c.metadata === null) out.push(`cell ${i} metadata`);
    if (!Array.isArray(c.source) || c.source.some((l, k) => typeof l !== 'string' || (k < c.source.length - 1 && !l.endsWith('\n')) || l.slice(0, -1).includes('\n'))) out.push(`cell ${i} source lines`);
    if (c.cell_type === 'code' && (!Array.isArray(c.outputs) || !('execution_count' in c))) out.push(`cell ${i} outputs and execution_count`);
  });
  return out;
}

test('render --format ipynb writes the prose as Markdown, python as code cells, bash fenced in Markdown', async () => {
  const out = path.join(tmp, 'tutorial.ipynb');
  const r = await call(['render', file, '--format', 'ipynb', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const nb = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(shapeProblems(nb), []);
  assert.deepEqual(nb.cells.map((c) => c.cell_type), ['markdown', 'code', 'markdown', 'markdown']);
  assert.deepEqual(nb.cells[0].source, ['# Tutorial\n', '\n', 'First we load it.\n', '\n', 'Then we sum it.']);
  assert.deepEqual(nb.cells[1].source, ['rows = load()\n', 'total = sum(rows)']);
  assert.deepEqual(nb.cells[1].outputs, []);
  assert.equal(nb.cells[1].execution_count, null);
  assert.equal(nb.cells[2].source.join(''), '```bash\npip install rows\n```');
  assert.equal(nb.cells[3].source.join(''), 'Done.');
  assert.deepEqual(nb.cells.map((c) => c.id), ['intro', 'load', 'cell-4', 'cell-5']);
  assert.deepEqual(nb.metadata.kernelspec, { display_name: 'Python 3', language: 'python', name: 'python3' });
  assert.equal(nb.metadata.language_info.name, 'python');
  assert.equal(nb.metadata.title, 'Tutorial');
});

test('a second export is the same bytes; --language picks the code cells and is for ipynb alone', async () => {
  const first = await call(['render', file, '--format', 'ipynb']);
  const second = await call(['render', file, '--format', 'ipynb']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, second.stdout);
  const bash = JSON.parse((await call(['render', file, '--format', 'ipynb', '--language', 'bash'])).stdout);
  assert.deepEqual(bash.cells.map((c) => c.cell_type), ['markdown', 'markdown', 'code', 'markdown']);
  assert.equal(bash.metadata.kernelspec.language, 'bash');
  const wrong = await call(['render', file, '--language', 'python']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--language is for --format ipynb/);
});

test('the default language is the most common code language in the doc, else python', () => {
  assert.equal(toNotebook({ blocks: [{ type: 'code', lang: 'r', value: 'a' }, { type: 'code', lang: 'R', value: 'b' }, { type: 'code', lang: 'py', value: 'c' }] }).metadata.kernelspec.name, 'ir');
  assert.equal(toNotebook({ blocks: [{ type: 'paragraph', content: text('no code') }] }).metadata.language_info.name, 'python');
});

test('a notebook imported and exported again gives the same cells, outputs aside', () => {
  const cells = [
    { cell_type: 'markdown', metadata: {}, source: ['# Sales report\n', '\n', 'Some *notes*.\n'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print("hi")'], outputs: [] },
    { cell_type: 'code', metadata: {}, execution_count: 2, source: '1 / 0', outputs: [] },
    { cell_type: 'code', metadata: {}, execution_count: 3, source: 'plot()', outputs: [] },
  ];
  const notebook = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells };
  const read = readNotebook(JSON.stringify(notebook));
  assert.equal(read.failure, undefined);
  const nb = toNotebook(read.doc);
  assert.deepEqual(shapeProblems(nb), []);
  const shape = (cs) => cs.map((c) => [c.cell_type, (Array.isArray(c.source) ? c.source.join('') : c.source).replace(/\n+$/, '')]);
  assert.deepEqual(shape(nb.cells), shape(cells));
  assert.equal(nb.metadata.title, 'Sales report');
  assert.deepEqual(readNotebook(JSON.stringify(nb)).doc, read.doc);
});

test('code holding a long run of line ends before more text is cut in linear time', () => {
  const run = '\n'.repeat(100_000);
  const nb = underBudget(250, () => toNotebook({ blocks: [{ type: 'code', lang: 'python', value: `a${run}x${run}` }] }));
  assert.deepEqual(nb.cells[0].source, ['a\n', ...Array(99_999).fill('\n'), 'x']);
  assert.deepEqual(toNotebook({ blocks: [{ type: 'code', lang: 'python', value: '\n\n' }] }).cells[0].source, []);
  assert.deepEqual(toNotebook({ blocks: [{ type: 'code', lang: 'python', value: 'a\r\n\n' }] }).cells[0].source, ['a\r']);
});

test('a block id holding a long run of - or of other signs makes its cell id in linear time', () => {
  const nb = underBudget(250, () =>
    toNotebook({
      blocks: [
        { type: 'code', id: `a${'-'.repeat(100_000)}b`, lang: 'python', value: '1' },
        { type: 'code', id: ` ${' -'.repeat(100_000)}z${'- '.repeat(100_000)}`, lang: 'python', value: '2' },
        { type: 'code', id: '-'.repeat(100_000), lang: 'python', value: '3' },
      ],
    }),
  );
  assert.deepEqual(nb.cells.map((c) => c.id), [`a${'-'.repeat(55)}`, 'z', 'cell-2']);
});

test('many blocks sharing an id are numbered in linear time, each taken id skipped', () => {
  const blocks = Array.from({ length: 20_000 }, () => ({ type: 'code', id: 'same', lang: 'python', value: 'x' }));
  const nb = underBudget(250, () => toNotebook({ blocks }));
  assert.deepEqual(nb.cells.map((c) => c.id), ['same', ...Array.from({ length: 19_999 }, (_, k) => `same-${k + 2}`)]);
  const ids = (list) => toNotebook({ blocks: list.map((id) => ({ type: 'code', id, lang: 'python', value: 'x' })) }).cells.map((c) => c.id);
  assert.deepEqual(ids(['a', 'a-2', 'a', 'a']), ['a', 'a-2', 'a-3', 'a-4']);
  assert.deepEqual(ids(['a', 'a', 'a-2', 'a', 'a-3', 'a']), ['a', 'a-2', 'a-2-2', 'a-3', 'a-3-2', 'a-4']);
});
