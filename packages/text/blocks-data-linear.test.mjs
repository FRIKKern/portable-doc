// A data block's figures and source refs are read in linear time. A figure is a number only when the whole
// string is one, tested by a regex whose digit runs cannot split a long run of digits two ways; an https:// ref's
// label drops its trailing slashes by a walk back from the end, not by /\/+$/, which retries from each slash of a
// long run inside the ref. Both were a square on a hostile string.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { mapTableCells } from './blocks-data.js';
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

test('a table with one long cell over many short rows does not pad each short row to it', () => {
  const [L, M] = [300_000, 20_000];
  const rows = [['x'.repeat(L)], ...Array.from({ length: M }, () => ['y'])];
  const out = underBudget(250, () => toPlainText({ blocks: [{ type: 'table', rows }] }));
  assert.equal(out, `${'x'.repeat(L)}\n${Array(M).fill('y').join('\n')}\n`);
});

test('a heatmap too wide for its width is cut into bands without writing the whole grid first', () => {
  const M = 5000;
  const cells = Array.from({ length: M }, () => [1, 1]);
  // A label outside ASCII, so a row padded to the whole grid's width would be measured character by character.
  const heat = { type: 'heatmap', cells, rowLabels: Array(M).fill('é'), colLabels: ['h'.repeat(M), 'c'] };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }, { width: 20 }));
  const ones = Array(M).fill('é  1').join('\n');
  assert.equal(out, `   ${'h'.repeat(M)}\n-  ${'-'.repeat(M)}\n${ones}\n\n   c\n-  -\n${ones}\n`);
});

test('many figures falling back to one long default source read it once', () => {
  const M = 60_000;
  const ref = `https://e.com${'/'.repeat(M)}`;
  const stats = { type: 'stats', sourceDefault: ref, items: Array.from({ length: M }, () => ({ value: 1 })) };
  const out = underBudget(250, () => toMarkdown({ blocks: [stats] }));
  assert.equal(out, `${'- **1**\n'.repeat(M)}\nSource: [e.com](${ref})\n`);
});

test('a keyed table of many columns and sparse row objects is written in linear time', () => {
  const M = 1500;
  const columns = Array.from({ length: M }, (_, j) => ({ text: 'h', key: `k${j}` }));
  const rows = Array.from({ length: M }, () => ({ k0: 'v' }));
  const out = underBudget(250, () => toPlainText({ blocks: [{ type: 'table', columns, rows }] }));
  assert.equal(out, `h${'  h'.repeat(M - 1)}\n-${'  -'.repeat(M - 1)}\n${Array(M).fill('v').join('\n')}\n`);
});

test('a keyed table row stops at its last value, blanks kept between', () => {
  const columns = [{ text: 'A', key: 'a' }, { text: 'B', key: 'b' }, { text: 'C', key: 'c' }];
  const rows = [{ c: 'z', a: 'x' }, { a: 'y' }, { b: null }];
  assert.equal(toPlainText({ blocks: [{ type: 'table', columns, rows }] }), 'A  B  C\n-  -  -\nx     z\ny\n');
  assert.equal(toMarkdown({ blocks: [{ type: 'table', columns, rows }] }), '| A | B | C |\n| --- | --- | --- |\n| x | | z |\n| y | | |\n| | | |\n');
});

test('the cells of sparse row objects under many keyed columns are mapped in linear time, in column order', () => {
  const M = 12_000;
  const b = { type: 'table', columns: Array.from({ length: M }, (_, j) => ({ key: `k${j}` })), rows: Array.from({ length: M }, () => ({ k3: 1, k1: 2, other: 3 })) };
  let seen;
  const out = underBudget(250, () => {
    seen = [];
    return mapTableCells(b, (x, path) => (seen.push(path), x * 10));
  });
  assert.equal(seen.length, 2 * M);
  assert.deepEqual(seen.slice(0, 4), ['/rows/0/k1', '/rows/0/k3', '/rows/1/k1', '/rows/1/k3']);
  assert.deepEqual(out.rows[0], { k3: 10, k1: 20, other: 3 });
  assert.deepEqual(Object.keys(out.rows[M - 1]), ['k3', 'k1', 'other']);
});

test('a span over a keyed table of blank row objects marks only the cells the rows have, in linear time', () => {
  const M = 3000;
  const columns = Array.from({ length: M }, (_, j) => ({ text: 'h', key: `k${j}` }));
  const rows = Array.from({ length: M }, () => ({}));
  const tbl = { type: 'table', columns, rows, spans: [{ row: 0, col: 0, rowspan: M, colspan: M }] };
  const out = underBudget(250, () => toPlainText({ blocks: [tbl] }));
  assert.equal(out, `h${'  h'.repeat(M - 1)}\n-${'  -'.repeat(M - 1)}\n`);
});

test('spans are applied in order while their cells fit the table, an origin covered by another span blanked', () => {
  const rows = [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']];
  const spans = [{ row: 0, col: 0, colspan: 2 }, { row: 0, col: 1, rowspan: 2 }, { row: 1, col: 0, colspan: 3, rowspan: 2 }, { row: 2, col: 2 }];
  // The first two (2 and 2 cells) fit the 9; the third (6) would pass the 5 left, so it and all after are dropped.
  assert.equal(toPlainText({ blocks: [{ type: 'table', rows, spans }] }), 'a     c\nd     f\ng  h  i\n');
});

test('a span over a keyed table hiding each row object\'s one far value is written in linear time', () => {
  const M = 3000;
  const columns = Array.from({ length: M }, (_, j) => ({ text: 'h', key: `k${j}` }));
  const rows = Array.from({ length: M }, () => ({ [`k${M - 1}`]: 'v' }));
  const tbl = { type: 'table', columns, rows, spans: [{ row: 0, col: 0, rowspan: M, colspan: M }] };
  const out = underBudget(250, () => toPlainText({ blocks: [tbl] }));
  assert.equal(out, `h${'  h'.repeat(M - 1)}\n-${'  -'.repeat(M - 1)}\n`);
});

test('a keyed row is written to its last value a span leaves shown', () => {
  const columns = [{ text: 'A', key: 'a' }, { text: 'B', key: 'b' }, { text: 'C', key: 'c' }];
  const rows = [{ a: 'x', b: 'y', c: 'z' }, { a: 'p', c: 'q' }, { b: 'r' }];
  const spans = [{ row: 1, col: 1, colspan: 2, rowspan: 2 }];
  assert.equal(toPlainText({ blocks: [{ type: 'table', columns, rows, spans }] }), 'A  B  C\n-  -  -\nx  y  z\np\n');
  assert.equal(toMarkdown({ blocks: [{ type: 'table', columns, rows, spans }] }), '| A | B | C |\n| --- | --- | --- |\n| x | y | z |\n| p | | |\n| | | |\n');
});

test('a key many columns share, under a span hiding them all, is read once a row, in linear time', () => {
  const M = 3000;
  const columns = Array.from({ length: M }, () => ({ text: 'h', key: 'k' }));
  const rows = Array.from({ length: M }, () => ({ k: 'v' }));
  const tbl = { type: 'table', columns, rows, spans: [{ row: 0, col: 0, rowspan: M, colspan: M }] };
  const out = underBudget(250, () => toPlainText({ blocks: [tbl] }));
  assert.equal(out, `h${'  h'.repeat(M - 1)}\n-${'  -'.repeat(M - 1)}\nv\n`);
});

test('a blank value under a key many columns share is written once a row, in linear time', () => {
  const M = 4000;
  const columns = Array.from({ length: M }, () => ({ text: 'h', key: 'k' }));
  const rows = Array.from({ length: M }, () => ({ k: '' }));
  const out = underBudget(250, () => toPlainText({ blocks: [{ type: 'table', columns, rows }] }));
  assert.equal(out, `h${'  h'.repeat(M - 1)}\n-${'  -'.repeat(M - 1)}\n`);
});

test('a key shared by columns of each type is written each one\'s way', () => {
  const columns = [{ text: 'D', key: 'k', type: 'delta' }, { text: 'P', key: 'k' }, { text: 'S', key: 'k', type: 'spark' }, { text: 'Q', key: 'q' }];
  const rows = [{ k: 5 }, { k: [1, 2] }, { k: '', q: 'z' }];
  assert.equal(toPlainText({ blocks: [{ type: 'table', columns, rows }] }), '  D  P   S    Q\n---  --  ---  -\n▲ 5  5   5\n 12  12  1 2\n              z\n');
});

test('keyed values are numbered as reference links in the order the row shows them', () => {
  const link = (href) => [{ type: 'text', text: 'go', marks: [{ type: 'link', href }] }];
  const columns = [{ text: 'A', key: 'b' }, { text: 'B', key: 'a' }, { text: 'C', key: 'b' }];
  const tbl = { type: 'table', columns, rows: [{ a: link('https://x.example/1'), b: link('https://x.example/2') }] };
  const out = toMarkdown({ blocks: [tbl] }, { links: 'reference' });
  assert.equal(out, '| A | B | C |\n| --- | --- | --- |\n| [go][1] | [go][2] | [go][1] |\n\n[1]: https://x.example/2\n[2]: https://x.example/1\n');
});

test('a shared key is looked up anew on each row a span starts or ends in', () => {
  const columns = [{ text: 'A', key: 'k' }, { text: 'B', key: 'q' }, { text: 'C', key: 'k' }, { text: 'D', key: 'k' }];
  const rows = Array.from({ length: 5 }, () => ({ k: 'v' }));
  const spans = [{ row: 1, col: 0, colspan: 3, rowspan: 2 }, { row: 3, col: 2, colspan: 2 }];
  assert.equal(toPlainText({ blocks: [{ type: 'table', columns, rows, spans }] }), 'A  B  C  D\n-  -  -  -\nv     v  v\nv        v\n         v\nv     v\nv     v  v\n');
});

test('a row whose shared key is hidden by many spans starting in it is written in linear time', () => {
  const M = 20_000;
  const columns = Array.from({ length: 2 * M }, (_, j) => ({ text: 'h', key: j % 2 ? 'k' : 'q' }));
  const spans = Array.from({ length: M }, (_, i) => ({ row: 0, col: 2 * i, colspan: 2 }));
  const tbl = { type: 'table', columns, rows: [{ k: 'v' }], spans };
  const out = underBudget(250, () => toPlainText({ blocks: [tbl] }));
  assert.equal(out, `h${'  h'.repeat(2 * M - 1)}\n-${'  -'.repeat(2 * M - 1)}\n`);
});

test('a shared key hidden by long spans is not looked up anew for every unrelated span, in linear time', () => {
  const M = 8000;
  // Columns 0..2M-1 alternate q and k, each k column hidden from row 0 down; 2M and 2M+1 take a short span each row.
  const columns = [...Array.from({ length: 2 * M }, (_, j) => ({ text: 'h', key: j % 2 ? 'k' : 'q' })), { text: 'x', key: 'x' }, { text: 'y', key: 'y' }];
  const rows = Array.from({ length: M }, () => ({ k: 'v' }));
  const spans = [...Array.from({ length: M }, (_, i) => ({ row: 0, col: 2 * i, colspan: 2, rowspan: M })), ...Array.from({ length: M }, (_, r) => ({ row: r, col: 2 * M, colspan: 2 }))];
  const tbl = { type: 'table', columns, rows, spans };
  const out = underBudget(250, () => toPlainText({ blocks: [tbl] }));
  assert.equal(out, `h${'  h'.repeat(2 * M - 1)}  x  y\n-${'  -'.repeat(2 * M + 1)}\n`);
});
