import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_POSITIONS, selectionRanges } from './lsp-select.js';

/** A synthetic doc of `n` blocks, a heading every tenth, formatted over many lines. */
const docText = (n) => JSON.stringify({ title: 'Guide', blocks: Array.from({ length: n }, (_, i) => (i % 10 === 0 ? { type: 'heading', level: 2, text: `Part ${i}` } : { type: 'paragraph', text: `Line ${i} of the guide, long enough to be read.` })) }, null, 2);

const ranges = (chain) => {
  const out = [];
  for (let s = chain; s; s = s.parent) out.push(s.range);
  return out;
};

test('selectionRange answers 5,000 positions on a 1.6 MB doc within 1 s of CPU', () => {
  const text = docText(19000);
  assert.ok(text.length >= 1.6e6, `the doc is ${text.length} chars`);
  const lines = text.split('\n').length;
  const positions = Array.from({ length: 5000 }, (_, i) => ({ line: Math.floor((i * lines) / 5000), character: 10 }));
  const before = process.cpuUsage();
  const result = selectionRanges(text, positions);
  const { user, system } = process.cpuUsage(before);
  assert.equal(result.length, 5000);
  assert.ok(user + system < 1e6, `took ${Math.round((user + system) / 1000)} ms of CPU`);
  assert.deepEqual(ranges(result.at(-1)).at(-1), { start: { line: 0, character: 0 }, end: { line: lines - 1, character: 1 } }, 'the whole doc last');
});

test('selectionRange gives each position its value, field, block, section and doc, innermost first', () => {
  const text = docText(12);
  const lines = text.split('\n');
  const line = lines.indexOf('      "text": "Line 1 of the guide, long enough to be read."');
  const [chain] = selectionRanges(text, [{ line, character: 17 }]);
  const r = (a, b, c, d) => ({ start: { line: a, character: b }, end: { line: c, character: d } });
  const width = lines[line].length;
  assert.deepEqual(ranges(chain).slice(0, 3), [r(line, 14, line, width), r(line, 6, line, width), r(line - 2, 4, line + 1, 5)]);
  assert.deepEqual(ranges(chain).at(3).start, { line: line - 7, character: 4 }, 'the section opens at its heading');
  assert.deepEqual(ranges(chain).at(-1), r(0, 0, lines.length - 1, 1));
  assert.deepEqual(selectionRanges('  {"blocks":[]}', [{ line: 0, character: 0 }]), [{ range: r(0, 0, 0, 0) }], 'before the doc: the empty range');
});

test('selectionRange answers at most MAX_POSITIONS positions in full, the rest with their empty range', () => {
  const text = docText(3);
  const positions = Array.from({ length: MAX_POSITIONS + 2 }, () => ({ line: 1, character: 4 }));
  const result = selectionRanges(text, positions);
  assert.equal(result.length, MAX_POSITIONS + 2);
  assert.ok(result[MAX_POSITIONS - 1].parent, 'the last one in the cap has its chain');
  assert.deepEqual(result[MAX_POSITIONS], { range: { start: { line: 1, character: 4 }, end: { line: 1, character: 4 } } });
});
