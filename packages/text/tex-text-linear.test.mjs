// SPDX-License-Identifier: Apache-2.0
// texText reads a long row of unknown macros once. Before a letter after an unknown macro, row asked
// out.endsWith(' ') of the whole row written so far, which flattened it on every atom: a square that took
// seconds on 100,000 unknown macros. Each case here is that row, under 250 ms, with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPlainText } from './index.js';
import { texText } from './tex-text.js';

const N = 100_000;

test('a long row of unknown macros, each with a space before its letter, is kept as written', () => {
  const tex = '\\foo a'.repeat(N);
  assert.equal(underBudget(250, () => texText(tex)), tex);
});

test('a long row of unknown macros, each over a group, gets the space before each letter', () => {
  assert.equal(underBudget(250, () => texText('\\foo{x}'.repeat(N))), '\\foo x'.repeat(N));
});

test('a long row of unknown macros in plain text, with scripts and known macros between them', () => {
  const tex = '\\foo x \\bar{y}^2 \\alpha'.repeat(N / 4);
  assert.equal(underBudget(250, () => toPlainText([{ type: 'equation', tex }])), `${'\\foo x \\bar y² α'.repeat(N / 4)}\n`);
});

test('an unknown macro still gets a space before a letter only when the row does not end in one', () => {
  assert.equal(texText('\\foo{x}\\foo{x}'), '\\foo x\\foo x');
  assert.equal(texText('\\foo x \\bar{y}^2'), '\\foo x \\bar y²');
  assert.equal(texText('\\foo\\bar{a}'), '\\foo\\bar a');
  // A group after the macro is the atom after it, so the letter after an empty group gets no space.
  assert.equal(texText('\\foo{ }{a}'), '\\fooa');
  assert.equal(texText('\\foo{}{a}'), '\\fooa');
});
