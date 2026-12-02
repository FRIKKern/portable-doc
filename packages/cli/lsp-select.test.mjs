import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_SELECTION_POSITIONS, selectionRanges } from './lsp-select.js';

const ranges = (chain) => {
  const out = [];
  for (let s = chain; s; s = s.parent) out.push(s.range);
  return out;
};

test('each selection chain is every value, field and section around the position, innermost first', () => {
  const blocks = [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Install "it".', marks: [{ type: 'link', href: '#a' }] }] },
    { type: 'heading', level: 3, text: 'More' },
    { type: 'list', items: [{ text: 'one' }, { text: 'two' }] },
    { type: 'heading', level: 2, text: 'Usage' },
  ];
  const text = `﻿{"title": "Guide",\n "blocks": [\n${blocks.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`;
  const positions = [];
  text.split('\n').forEach((line, l) => {
    for (let c = 0; c <= line.length; c++) positions.push({ line: l, character: c });
  });
  const chains = selectionRanges(text, positions);
  const key = (r) => `${r.start.line}:${r.start.character}-${r.end.line}:${r.end.character}`;
  const spans = new Map();
  for (const c of chains) for (const r of ranges(c)) spans.set(key(r), r);
  const before = (a, b) => a.line < b.line || (a.line === b.line && a.character <= b.character);
  const size = (r) => (r.end.line - r.start.line) * 1e6 + r.end.character - r.start.character;
  positions.forEach((p, i) => {
    const around = [...spans.values()].filter((r) => before(r.start, p) && before(p, r.end)).sort((a, b) => size(a) - size(b));
    const want = around.length ? around : [{ start: p, end: p }];
    assert.deepEqual(ranges(chains[i]), want, `at ${p.line}:${p.character}`);
  });
  assert.ok(spans.size > 20, 'the doc has values, fields and sections to grow through');
});

test('selectionRange with 5,000 positions on a 1.6 MB doc answers within 1 s of CPU', () => {
  const blocks = [];
  for (let i = 0; blocks.length < 12000; i++) {
    if (i % 10 === 0) blocks.push({ type: 'heading', level: 2, text: `Part ${i}` });
    else blocks.push({ type: 'paragraph', content: [{ type: 'text', value: `Line ${i} `.padEnd(100, 'x'), marks: ['strong'] }] });
  }
  // One block a line, as an editor holds a doc.
  const text = `{"blocks": [\n${blocks.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`;
  assert.ok(text.length > 1.6e6, `${text.length} characters`);
  const positions = Array.from({ length: 5000 }, (_, i) => ({ line: 1 + ((i * 7) % blocks.length), character: 30 }));
  const chains = underBudget(1000, () => selectionRanges(text, positions));
  assert.equal(chains.length, 5000);
  const [inner, ...rest] = ranges(chains[1]);
  assert.equal(inner.start.line, 8, 'the innermost range is on the line asked');
  assert.deepEqual(rest.at(-1), { start: { line: 0, character: 0 }, end: { line: blocks.length + 1, character: 2 } }, 'the whole doc last');
});

test(`at most ${MAX_SELECTION_POSITIONS} positions per request get a chain; the rest get an empty range`, () => {
  const text = '{"blocks": [{"type": "paragraph", "text": "Hi"}]}';
  const positions = Array.from({ length: MAX_SELECTION_POSITIONS + 3 }, () => ({ line: 0, character: 20 }));
  const chains = selectionRanges(text, positions);
  assert.equal(chains.length, positions.length, 'one answer per position, as LSP asks');
  assert.ok(chains[MAX_SELECTION_POSITIONS - 1].parent);
  assert.deepEqual(chains.at(-1), { range: { start: positions[0], end: positions[0] } });
});
