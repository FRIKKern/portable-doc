// Seeded fuzz of the notebook import: random notebooks (valid JSON with odd cells and outputs, their
// Markdown from packages/text/import-fuzz-cases.mjs; sometimes not JSON, or not nbformat 4) through
// import's readNotebook, with ids and without, images named or left out. Each gives a doc whose
// blocks validate and whose notices are whole, or a read failure with a message; nothing throws.
// FUZZ_SEED and FUZZ_COUNT pick the seeds, as in packages/text/import-fuzz.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fuzz, importProblem, markdownOf, noise, pick, resultProblem } from '../text/import-fuzz-cases.mjs';
import { readNotebook } from './notebook-import.js';

// Values no notebook should hold where text or a list goes; {"toString": 1} once made String() throw.
const odd = (rnd) => pick(rnd, [null, 0, -1.5, true, '', 'x', [], {}, [1, null, ['a']], { toString: 1 }, { valueOf: 1, toString: 1 }, [{ toString: 1 }]]);
// Text as a notebook holds it: one string, or a list of lines.
const lines = (rnd, s) => (rnd(2) ? s : s.split(/(?<=\n)/));

const OUTPUTS = [
  (rnd) => ({ output_type: 'stream', name: pick(rnd, ['stdout', 'stderr', 7]), text: lines(rnd, `\u001b[3${rnd(8)}m${noise(rnd)}\u001b[0m\n${noise(rnd)}`) }),
  (rnd) => ({ output_type: 'error', ename: pick(rnd, ['ValueError', '', odd(rnd)]), evalue: pick(rnd, ['bad', odd(rnd)]), traceback: pick(rnd, [[noise(rnd), 3, null, odd(rnd)], 'x', odd(rnd)]) }),
  (rnd) => ({
    output_type: pick(rnd, ['execute_result', 'display_data']),
    metadata: {},
    data: pick(rnd, [{ 'image/png': pick(rnd, ['iVBORw0KGgo=', noise(rnd), ['iVBO', 'Rw0K\n'], odd(rnd)]) }, { 'image/jpeg': '/9j/', 'text/plain': noise(rnd) }, { 'text/plain': lines(rnd, noise(rnd)), 'text/html': '<b>x</b>' }, odd(rnd)]),
  }),
  (rnd) => ({ output_type: pick(rnd, ['update_display_data', 'nope', odd(rnd)]), data: odd(rnd) }),
  odd,
];
const CELLS = [
  (rnd) => ({ cell_type: 'markdown', metadata: {}, source: lines(rnd, markdownOf(rnd)) }),
  (rnd) => ({ cell_type: 'code', execution_count: pick(rnd, [1, null]), metadata: {}, source: pick(rnd, [lines(rnd, noise(rnd)), odd(rnd)]), outputs: pick(rnd, [Array.from({ length: rnd(4) }, () => pick(rnd, OUTPUTS)(rnd)), odd(rnd)]) }),
  (rnd) => ({ cell_type: 'raw', source: pick(rnd, [lines(rnd, noise(rnd)), odd(rnd)]) }),
  (rnd) => ({ cell_type: pick(rnd, ['heading', '', odd(rnd)]), source: 'x' }),
  odd,
];

/** A random notebook's text: mostly nbformat 4 JSON with odd cells, sometimes an old or missing nbformat, cut short, or noise. */
function notebookOf(rnd) {
  const nb = {
    nbformat: pick(rnd, [4, 4, 4, 5, '4', 3, odd(rnd)]),
    nbformat_minor: rnd(6),
    metadata: pick(rnd, [{}, { kernelspec: { language: pick(rnd, ['python', '', 42]) } }, { language_info: { name: 'r' } }, { title: pick(rnd, ['T', '  ', 7, odd(rnd)]) }, odd(rnd)]),
    cells: rnd(10) ? Array.from({ length: rnd(8) }, () => pick(rnd, CELLS)(rnd)) : odd(rnd),
  };
  const text = JSON.stringify(nb, null, rnd(2) ? 1 : undefined);
  return pick(rnd, [text, text, text, text, text.slice(0, rnd(text.length + 1)), noise(rnd)]);
}

const notebookProblem = (out) => {
  if (out.failure) return out.failure.kind === 'read' && typeof out.failure.message === 'string' && out.failure.message ? undefined : `a failure without a message: ${JSON.stringify(out.failure)}`;
  if (out.doc.title !== undefined && typeof out.doc.title !== 'string') return `title is ${JSON.stringify(out.doc.title)}`;
  return resultProblem({ blocks: out.doc.blocks, notices: out.notices });
};

test('random notebooks: readNotebook gives blocks that validate and whole notices, or a read failure, and never throws', { timeout: 120_000 }, () => {
  fuzz('readNotebook', notebookOf, (text) =>
    importProblem((t) => readNotebook(t), notebookProblem, text) ?? importProblem((t) => readNotebook(t, { ids: true, images: 'nb' }), notebookProblem, text));
});

test('a value whose toString is no function, and a heading id two cells share, give a valid doc, the second id taken off with a notice', () => {
  const bad = { toString: 1 };
  const cells = [
    { cell_type: 'markdown', source: '# One {#a}' },
    { cell_type: 'markdown', source: ['# Two {#a}'] },
    { cell_type: 'code', source: [bad], outputs: [{ output_type: 'error', ename: bad, evalue: bad, traceback: [bad] }, { output_type: 'stream', text: [bad] }] },
  ];
  const out = readNotebook(JSON.stringify({ nbformat: 4, cells }));
  assert.equal(notebookProblem(out), undefined);
  assert.deepEqual(out.doc.blocks.slice(0, 2).map((b) => b.id), ['a', undefined]);
  assert.deepEqual(out.notices.filter((n) => n.code === 'block_id_used'), [{ code: 'block_id_used', cell: 2, path: '/blocks/1', id: 'a', fix: 'give the block an id no other cell uses' }]);
});
