// SPDX-License-Identifier: Apache-2.0
// The shared helpers in util.js read a long run of spaces or newlines once. tableOut turned each whitespace run
// with a line break into one break with /\s*\n\s*/g and folded the spaces before a pipe with / {2,}\|/g, fence
// cut trailing newlines with /\n+$/, and escLineStart told a table's delimiter row by a free `\|?\s*$` after the
// cells' own \s*: each rescanned a run from every character in it, a square that took seconds on 100,000 spaces.
// Each case here is that run, under 100 ms, with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { escLineStart, fence, tableOut } from './util.js';

const N = 100_000;
const spaces = ' '.repeat(N);

test('tableOut keeps a cell with a long space run and no line break as it is, in Markdown and in text', () => {
  const cell = `a${spaces}b`;
  assert.equal(underBudget(100, () => tableOut(null, [[cell]], true)), `| |\n| --- |\n| ${cell} |`);
  assert.equal(underBudget(100, () => tableOut(null, [[cell]], false)), cell);
});

test('tableOut folds two or more spaces before a pipe to one, after a long run with no pipe', () => {
  // The run inside the cell has no pipe after it; the cell's own trailing spaces do, and fold.
  const cell = `a${spaces}b${'  '}`;
  assert.equal(underBudget(100, () => tableOut(['h'], [[cell]], true)), `| h |\n| --- |\n| a${spaces}b |`);
});

test('tableOut still turns each whitespace run with a line break into one break', () => {
  const cell = `a${spaces}\n${spaces}b \t c`;
  assert.equal(underBudget(100, () => tableOut(null, [[cell]], true)), `| |\n| --- |\n| a<br>b \t c |`);
  assert.equal(underBudget(100, () => tableOut(null, [[cell]], false)), 'a b \t c');
  // Short cells, as main wrote them: an escaped pipe keeps its spaces, a cell's own spaces before ` |` fold.
  assert.equal(tableOut(null, [['x \n\n y', 'p  |  q']], true), '| | |\n| --- | --- |\n| x<br>y | p  \\|  q |');
  assert.equal(tableOut(['a  ', ' b'], [['  c  ', 'd \n e'], ['f']], true), '| a |  b |\n| --- | --- |\n|   c | d<br>e |\n| f | |');
});

test('fence drops only the trailing newlines, after a long run of newlines inside the code', () => {
  const code = `${'\n'.repeat(N)}x`;
  assert.equal(underBudget(100, () => fence(code)), '```\n' + code + '\n```');
  assert.equal(underBudget(100, () => fence(`x${'\n'.repeat(N)}`)), '```\nx\n```');
  assert.equal(fence('\n\n\n'), '```\n```');
});

test('escLineStart tells a delimiter row from a line that only starts like one, after a long space run', () => {
  const line = `|-${spaces}x`;
  assert.equal(underBudget(100, () => escLineStart(line)), line);
  assert.equal(underBudget(100, () => escLineStart(`|-${spaces}`)), `\\|-${spaces}`);
  assert.equal(underBudget(100, () => escLineStart(`| --- | :-: |${spaces}`)), `\\| --- | :-: |${spaces}`);
  assert.equal(escLineStart('|-|- x'), '|-|- x');
  assert.equal(escLineStart(':--- | ---:'), '\\:--- | ---:');
});
