// A data block's figures and source refs are read in linear time. A figure is a number only when the whole
// string is one, tested by a regex whose digit runs cannot split a long run of digits two ways; an https:// ref's
// label drops its trailing slashes by a walk back from the end, not by /\/+$/, which retries from each slash of a
// long run inside the ref. Both were a square on a hostile string.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown, toPlainText } from './index.js';

const RUN = 100_000;
const digits = '1'.repeat(RUN);
const stat = (extra) => ({ blocks: [{ type: 'stat', value: '71', label: 'units', ...extra }] });

test('a source ref holding a long run of slashes inside is labelled in linear time', () => {
  const ref = `https://example.com${'/'.repeat(RUN)}x`;
  const out = underBudget(250, () => toMarkdown(stat({ source: ref })));
  assert.equal(out, `**71** — units\n\nSource: [example.com${'/'.repeat(RUN)}x](${ref})\n`);
});

test('a source ref ending in a long run of slashes drops them all from its label, in linear time', () => {
  const ref = `https://example.com/a${'/'.repeat(RUN)}`;
  const out = underBudget(250, () => toMarkdown(stat({ source: ref })));
  assert.equal(out, `**71** — units\n\nSource: [example.com/a](${ref})\n`);
});

test('a source label drops only its trailing slashes', () => {
  assert.equal(toMarkdown(stat({ source: 'https://example.com/a///' })), '**71** — units\n\nSource: [example.com/a](https://example.com/a///)\n');
  assert.equal(toMarkdown(stat({ source: 'https://example.com//a' })), '**71** — units\n\nSource: [example.com//a](https://example.com//a)\n');
  assert.equal(toPlainText(stat({ source: 'https://example.com/a///' })), '71 — units\n\nSource: https://example.com/a///\n');
  assert.equal(toPlainText({ blocks: [{ type: 'stat', value: '71', source: 'https:////' }] }), '71\n\nSource: https:////\n');
});

test('a trend figure of a long run of digits that is no number is dropped in linear time', () => {
  const spark = [`${digits}x`, `${digits}.${digits}x`, `${digits}e${digits}x`, `.${digits}x`, `-${digits}.x`, '2'];
  const out = underBudget(250, () => toPlainText(stat({ spark })));
  assert.equal(out, '71 — units\n\nTrend: 2\n');
});

test('a heatmap cell of a long run of digits that is no number reads as 0, in linear time', () => {
  const heat = { type: 'heatmap', cells: [[`${digits}x`, '2']], rowLabels: ['a'], colLabels: ['p', 'q'] };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }));
  assert.equal(out, '   p  q\n-  -  -\na  0  2\n');
});

test('a figure is a number only when the whole string is one', () => {
  const spark = ['1', '2.5', '.5', '1.', '1e3', '-2', '+3', ' 4 ', '1E-2', 'x1', '1x', '.', '1.2.3', 'e3', '1e', '--1', ' 1'];
  assert.equal(toPlainText(stat({ spark })), '71 — units\n\nTrend: 1, 2.5, 0.5, 1, 1000, -2, 3, 4, 0.01, 1\n');
});

// A table is written in time linear in what it writes. util's tableOut pads every row to the widest and
// searches the right-aligned columns at each cell; a plain-text line ends trimmed, so a chart with one long
// series and many short ones, or a heatmap or table with one long row and many short ones, cost a square
// for an output of their sum. The blanks past a row's last cell are now never padded, and the right-aligned
// columns are looked up in a set.
const N = 3000;

test('a chart with one long series and many one-point series is written in linear time', () => {
  const series = [{ label: 'a', points: Array(N).fill(1) }, ...Array.from({ length: N }, () => ({ label: 'b', points: [2] }))];
  const chart = { type: 'chart', series, axes: { xLabels: Array(N).fill('x') } };
  const out = underBudget(250, () => toPlainText({ blocks: [chart] }));
  const rows = [`x  1${'  2'.repeat(N)}`, ...Array(N - 1).fill('x  1')];
  assert.equal(out, `Line chart\n\n ${'  a'}${'  b'.repeat(N)}\n-${'  -'.repeat(N + 1)}\n${rows.join('\n')}\n`);
});

test('a chart row stops at its last series with a point, blanks kept between', () => {
  const series = [{ label: 'a', points: [1] }, { label: 'b', points: [2, 3, 4] }, { label: 'c', points: [5, 6] }];
  assert.equal(toPlainText({ blocks: [{ type: 'chart', series }] }), 'Line chart\n\n   a  b  c\n-  -  -  -\n1  1  2  5\n2     3  6\n3     4\n');
  assert.equal(toMarkdown({ blocks: [{ type: 'chart', series }] }), 'Line chart\n\n| | a | b | c |\n| --- | --- | --- | --- |\n| 1 | 1 | 2 | 5 |\n| 2 | | 3 | 6 |\n| 3 | | 4 | |\n');
});

test('a heatmap with one long row and many short ones is written in linear time', () => {
  const cells = [Array(N).fill(1), ...Array.from({ length: N }, () => [1])];
  const heat = { type: 'heatmap', cells, colLabels: Array(N).fill('c') };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }));
  assert.equal(out, `c${'  c'.repeat(N - 1)}\n-${'  -'.repeat(N - 1)}\n1${'  1'.repeat(N - 1)}\n${Array(N).fill('1').join('\n')}\n`);
});

test('a turned heatmap with one long row and many short ones is written in linear time', () => {
  const cells = [Array(N).fill(1), ...Array.from({ length: N - 2 }, () => [1])];
  const heat = { type: 'heatmap', cells, rowLabels: Array(N - 1).fill('r'), colLabels: Array(N).fill('c') };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }));
  const table = ` ${'  r'.repeat(N - 1)}\n-${'  -'.repeat(N - 1)}\nc${'  1'.repeat(N - 1)}\n${Array(N - 1).fill('c  1').join('\n')}`;
  assert.equal(out, `Turned for reading: each row here is a column of the heatmap.\n\n${table}\n`);
});

test('a heatmap with one long row and many short ones is cut into bands in linear time', () => {
  const cells = [Array(N).fill(1), ...Array.from({ length: N }, () => [1])];
  const heat = { type: 'heatmap', cells, rowLabels: Array(N + 1).fill('r'), colLabels: Array(N).fill('c') };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }, { width: 1000 }));
  const band = (k, first) => [` ${'  c'.repeat(k)}`, `-${'  -'.repeat(k)}`, `r${'  1'.repeat(k)}`, ...Array(N).fill(first ? 'r  1' : 'r')].join('\n');
  // 1000 wide: the label column and 333 columns of three each.
  const bands = [band(333, true), ...Array(8).fill(band(333, false)), band(3, false)];
  assert.equal(out, `${bands.join('\n\n')}\n`);
});

test('a table or sheet with one long row and many short ones is written in linear time', () => {
  const rows = [Array(N).fill('v'), ...Array.from({ length: N }, () => ['w'])];
  const want = `v${'  v'.repeat(N - 1)}\n${Array(N).fill('w').join('\n')}\n`;
  assert.equal(underBudget(250, () => toPlainText({ blocks: [{ type: 'table', rows }] })), want);
  assert.equal(underBudget(250, () => toPlainText({ blocks: [{ type: 'sheet', snapshot: { rows } }] })), want);
});
