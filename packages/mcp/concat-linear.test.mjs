import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { concat } from './concat.js';

const paragraph = (id) => ({ id, type: 'paragraph', text: id });

test('a repeated id takes the next free suffix each time, past ones already used', () => {
  const docs = [{ blocks: [paragraph('a'), paragraph('a'), paragraph('a-3')] }, { blocks: [paragraph('a'), paragraph('b'), paragraph('a')] }];
  const { doc, renamed } = concat(docs);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['a', 'a-2', 'a-3', 'a-4', 'b', 'a-5']);
  assert.deepEqual(renamed, [
    { from: 'a', to: 'a-2', path: '/blocks/1/id' },
    { from: 'a', to: 'a-4', path: '/blocks/3/id' },
    { from: 'a', to: 'a-5', path: '/blocks/5/id' },
  ]);
});

test('20,000 blocks of one id are renamed in one pass over their suffixes', () => {
  const n = 20_000;
  const docs = [{ blocks: Array.from({ length: n }, () => paragraph('a')) }, { blocks: [paragraph('a')] }];
  const { doc, renamed } = underBudget(250, () => concat(docs));
  assert.equal(renamed.length, n);
  assert.deepEqual(renamed[0], { from: 'a', to: 'a-2', path: '/blocks/1/id' });
  assert.deepEqual(renamed.at(-1), { from: 'a', to: `a-${n + 1}`, path: `/blocks/${n}/id` });
  assert.equal(new Set(doc.blocks.map((b) => b.id)).size, n + 1);
});

test('a run of ids already suffixed is skipped once, not once per repeat', () => {
  const n = 10_000;
  const taken = Array.from({ length: n }, (_, i) => paragraph(`a-${i + 2}`));
  const docs = [{ blocks: [paragraph('a'), ...taken] }, { blocks: Array.from({ length: n }, () => paragraph('a')) }];
  const { doc, renamed } = underBudget(250, () => concat(docs));
  assert.equal(renamed.length, n);
  assert.deepEqual(renamed[0], { from: 'a', to: `a-${n + 2}`, path: `/blocks/${n + 1}/id` });
  assert.deepEqual(renamed.at(-1), { from: 'a', to: `a-${2 * n + 1}`, path: `/blocks/${2 * n}/id` });
  assert.equal(new Set(doc.blocks.map((b) => b.id)).size, 2 * n + 1);
});
