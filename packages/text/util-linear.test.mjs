// SPDX-License-Identifier: Apache-2.0
// The shared helpers in util.js read a long run of spaces or newlines once. tableOut turned each whitespace run
// with a line break into one break with /\s*\n\s*/g and folded the spaces before a pipe with / {2,}\|/g, fence
// cut trailing newlines with /\n+$/, and escLineStart told a table's delimiter row by a free `\|?\s*$` after the
// cells' own \s*: each rescanned a run from every character in it, a square that took seconds on 100,000 spaces.
// Each case here is that run, under 100 ms, with the output it always had. The cases at the end are wide or
// backtick-heavy input: tableOut walked its right-aligned columns for every cell, wrapText trimmed a blank line's
// whole start again at each word, and its Markdown parts read a code span's opener with no closer to the line's
// end from every backtick; each is a square, and each case here is under 250 ms with the output it always had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { escLineStart, fence, tableOut, wrapText } from './util.js';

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

test('tableOut right-aligns many columns with one look-up per cell, in Markdown and in text', () => {
  // Text mode measures each cell's terminal width as well, so it gets fewer columns for the same budget.
  for (const [cols, md] of [[100_000, true], [60_000, false]]) {
    const all = Array.from({ length: cols }, (_, i) => i);
    const ones = Array(cols).fill('1');
    const expected = md ? `|${' |'.repeat(cols)}\n| ${Array(cols).fill('---:').join(' | ')} |\n| ${ones.join(' | ')} |` : ones.join('  ');
    assert.equal(underBudget(250, () => tableOut(null, [ones], md, all)), expected);
  }
  assert.equal(tableOut(['h', 'i', 'j'], [['1', '2', '3']], true, [0, 2]), '| h | i | j |\n| ---: | --- | ---: |\n| 1 | 2 | 3 |');
  assert.equal(tableOut(['h', 'i', 'j'], [['10', '2', '3']], false, [0, 2]), ' h  i  j\n--  -  -\n10  2  3');
});

test('wrapText keeps a long line of tabs between spaces blank without trimming it again at each word', () => {
  assert.equal(underBudget(250, () => wrapText('\t '.repeat(50_000), 10)), '');
  assert.equal(wrapText('\t \t a b', 3), '\t \t a\nb');
});

test('wrapText reads Markdown backticks with no closer once, not to the line end from each', () => {
  // An escaped backtick leaves a one-backtick opener in each `` run, and no run of one closes it.
  const pairs = 10_000;
  const expected = Array(pairs).fill('\\`` \\``').join('\n');
  assert.equal(underBudget(250, () => wrapText('\\`` '.repeat(pairs * 2), 10, true)), expected);
  assert.equal(wrapText('a `b c` d ``e` f', 3, true), 'a\n`b c`\nd\n``e`\nf');
});

test('tableOut reads a `right` that is no list with its own includes, as it always did', () => {
  assert.throws(() => tableOut(null, [['x']], true, null), TypeError);
  assert.throws(() => tableOut(null, [['x']], false, null), TypeError);
  assert.throws(() => tableOut(null, [['']], false, null), TypeError);
  assert.equal(tableOut(null, [['x']], true, '0'), '| |\n| ---: |\n| x |');
  assert.equal(tableOut(['h', 'i'], [['10', '2']], false, '0'), ' h  i\n--  -\n10  2');
});

test('tableOut in text builds a short row under a wide one to its own last cell, not the width of the table', () => {
  const cols = 2_000;
  const rows = [Array(cols).fill('x'), ...Array.from({ length: cols }, () => ['x'])];
  const expected = [Array(cols).fill('x').join('  '), ...Array(cols).fill('x')].join('\n');
  assert.equal(underBudget(250, () => tableOut(null, rows, false)), expected);
  // A blank cell between two others keeps its padding; blank and missing cells after the last one go.
  assert.equal(tableOut(['a', 'bb', 'c'], [['x', ' ', 'y'], ['x', '', ' '], ['x']], false), 'a  bb  c\n-  --  -\nx      y\nx\nx');
});

test('tableOut in text pads no last cell to its column under a long one, unless it is right-aligned', () => {
  const n = 40_000;
  const rows = [['x'.repeat(n)], ...Array.from({ length: n }, () => ['x'])];
  assert.equal(underBudget(250, () => tableOut(null, rows, false)), ['x'.repeat(n), ...Array(n).fill('x')].join('\n'));
  // A right-aligned last cell keeps its padding; a cell's own trailing space still goes with the line's end.
  assert.equal(tableOut(null, [['aaa', 'bbb'], ['a', 'b ']], false, [1]), 'aaa  bbb\na     b');
  assert.equal(tableOut(null, [['aaa', 'bbb'], ['a ', ' ']], false), 'aaa  bbb\na');
});
