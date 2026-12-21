// SPDX-License-Identifier: Apache-2.0
// A line block stops at a line that reads as a pipe table's delimiter row, tested by a regex. Its old form put
// \s* then \|? then \s* at the end, and tried each split of a long run of spaces two ways: a square on a line
// block line like '| -' with many spaces and then x. The new form matches the same lines in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { pandocToMarkdown } from './pandoc-import.js';

const RUN = 100_000;
const pad = ' '.repeat(RUN);

test('a line block line of a dash, a long run of spaces and a word is read in linear time', () => {
  const out = underBudget(250, () => pandocToMarkdown(`| -${pad}x\n`));
  assert.equal(out.markdown, `\\-${pad}x\n`);
});

test('a line block line of a dash, a pipe and long runs of spaces is read in linear time', () => {
  const out = underBudget(250, () => pandocToMarkdown(`| -${pad}|${pad}x\n`));
  assert.equal(out.markdown, `\\-${pad}|${pad}x\n`);
});

test('a line block still stops at a delimiter row with long runs of spaces, in linear time', () => {
  assert.equal(underBudget(250, () => pandocToMarkdown(`| a\n| -${pad}|${pad}\n`)), null);
  assert.equal(underBudget(250, () => pandocToMarkdown(`| a\n| -:${pad}|${pad}:-:${pad}|\n`)), null);
});

test('a line block stops at a delimiter row and reads other lines as before', () => {
  for (const row of ['| - | :-: |', '| -  \t ', '| -: |   ', '| :--', '|  -|-|']) assert.equal(pandocToMarkdown(`| a\n${row}\n`), null, row);
  assert.equal(pandocToMarkdown('| -   x\n').markdown, '\\-   x\n');
  assert.equal(pandocToMarkdown('| - |  x\n').markdown, '\\- |  x\n');
  assert.equal(pandocToMarkdown('| a\n| b\n').markdown, 'a\\\nb\n');
});
