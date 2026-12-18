// SPDX-License-Identifier: Apache-2.0
// Hugo's +++ front matter writes many keys of one [table] once each. tomlBlock built each table's rows by
// copying the table's list for every key it added, a square in the table's key count that took seconds on
// 40,000 keys. Each case here is that table, under 250 ms, with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMarkdown, toMarkdown } from './index.js';
import { frontMatterOf } from './round-trip.js';

const N = 40_000;

test('a +++ table with many keys writes each key once, under its header, in meta order', () => {
  const meta = { frontMatterForm: 'toml' };
  for (let i = 0; i < N; i++) meta[`params.k${i}`] = i;
  const rows = Array.from({ length: N }, (_, i) => `k${i} = ${i}\n`).join('');
  const want = `+++\ntitle = "T"\n[params]\n${rows}+++\n`;
  assert.deepEqual(underBudget(250, () => frontMatterOf({ title: 'T', meta })), { text: want, lost: [] });
  const { markdown, lost } = underBudget(250, () => toMarkdown({ title: 'T', meta, blocks: [] }, { mode: 'round-trip' }));
  assert.equal(markdown, want);
  assert.deepEqual(lost, []);
  // It reads back as the same meta.
  const front = readMarkdown(markdown).front;
  assert.equal(front.lines, N + 4);
  assert.deepEqual(front.keys, { title: 'T', ...meta });
});

test('two tables filled in turn keep their first-key order, plain keys first, when the toml form is forced', () => {
  const meta = {};
  for (let i = 0; i < N; i++) {
    meta[`b.k${i}`] = 'x';
    meta[`a.k${i}`] = true;
  }
  meta.top = 1;
  const b = Array.from({ length: N }, (_, i) => `k${i} = "x"\n`).join('');
  const a = Array.from({ length: N }, (_, i) => `k${i} = true\n`).join('');
  const want = `+++\ntop = 1\n[b]\n${b}[a]\n${a}+++\n`;
  assert.deepEqual(underBudget(250, () => frontMatterOf({ meta }, 'toml')), { text: want, lost: [] });
});

test('small tables, as main wrote them: nested names, a key per table, a header at its first key', () => {
  const meta = { frontMatterForm: 'toml', 'p.q.r': 1, x: 'y', 'p.s': [1, 'a'], 'p.q.t': false, 'z.d': '2024-05-01' };
  assert.equal(frontMatterOf({ title: 'T', meta }).text, '+++\ntitle = "T"\nx = "y"\n[p.q]\nr = 1\nt = false\n[p]\ns = [1, "a"]\n[z]\nd = 2024-05-01\n+++\n');
  assert.equal(frontMatterOf({ meta: { frontMatterForm: 'toml' } }).text, '+++\n+++\n');
});
