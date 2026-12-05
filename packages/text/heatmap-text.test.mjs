// A heatmap in every text form keeps its numbers, never only its colours: a table of row and column
// labels and values, and with marginals a Σ row and column of totals (heatmapTable in blocks-data.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEAT_TURNED } from './blocks-data.js';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';
import { cellWidth } from './util.js';

const HEAT = {
  type: 'heatmap',
  cells: [[1, 2, 3, 4], [5, 6.5, 7, 8], [9, 10, 11, 12]],
  rowLabels: ['Mon', 'Tue', 'Wed'],
  colLabels: ['Q1', 'Q2', 'Q3', 'Q4'],
  marginals: true,
};
const WIDE = {
  type: 'heatmap',
  cells: [Array.from({ length: 25 }, (_, i) => i), Array.from({ length: 25 }, (_, i) => i * 2)],
  rowLabels: ['north', 'south'],
  colLabels: Array.from({ length: 25 }, (_, i) => `w${i + 1}`),
};

test('Markdown: a 3 by 4 heatmap with marginals is a table of labels, values and a Σ row and column', () => {
  const md = toMarkdown([HEAT]);
  for (const row of [
    '| | Q1 | Q2 | Q3 | Q4 | Σ |',
    '| Mon | 1 | 2 | 3 | 4 | 10 |',
    '| Tue | 5 | 6.5 | 7 | 8 | 26.5 |',
    '| Wed | 9 | 10 | 11 | 12 | 42 |',
    '| Σ | 15 | 18.5 | 21 | 24 | 78.5 |',
  ]) assert.ok(md.includes(row), `${row}\n${md}`);
});

test('a value is shown as the renderer shows it: a whole number in full, any other to one decimal', () => {
  const md = toMarkdown([{ type: 'heatmap', cells: [[0.125, 2.25, 1234567]] }]);
  assert.ok(md.includes('| 0.1 | 2.3 | 1234567 |'), md);
  assert.equal(toMarkdown([{ type: 'heatmap', cells: [] }]).trim(), 'heatmap — no data');
});

test('plain text: an aligned grid, a wide label counted as two columns', () => {
  const text = toPlainText([{ ...HEAT, rowLabels: ['東京', 'Tue', 'Wed'] }]);
  const lines = text.trimEnd().split('\n');
  // Each row's first value starts at the same terminal column as the head's first label.
  const at = (line, word) => cellWidth(line.slice(0, line.indexOf(word)));
  assert.equal(at(lines[0], 'Q1'), 6, text);
  assert.equal(at(lines[2], '1'), 6, text);
  assert.equal(at(lines[3], '5'), 6, text);
  assert.equal(at(lines[5], '15'), 6, text);
});

test('plain text with a width: a grid wider than it is cut into bands, each line within it, each band with the row labels', () => {
  const text = toPlainText([HEAT], { width: 20 });
  const lines = text.trimEnd().split('\n');
  for (const line of lines) assert.ok(cellWidth(line) <= 20, `${line}\n${text}`);
  const bands = text.trimEnd().split('\n\n');
  assert.ok(bands.length >= 2, text);
  for (const band of bands) for (const label of ['Mon', 'Tue', 'Wed', 'Σ']) assert.ok(band.includes(label), band);
  for (const value of ['Q4', '26.5', '78.5']) assert.ok(text.includes(value), text);
  // Without a width the grid stays one table.
  assert.equal(toPlainText([HEAT]).trimEnd().split('\n\n').length, 1);
});

test('email: an inline-styled table with labels, values and totals', () => {
  const html = toEmailHtml([HEAT]);
  assert.match(html, /<table style="[^"]+"><thead><tr><th align="left" style="[^"]+"><\/th><th align="right" style="[^"]+">Q1<\/th>/);
  assert.match(html, /<th align="left" scope="row" style="[^"]+">Mon<\/th><td align="right" style="[^"]+">1<\/td>/);
  assert.match(html, /<td align="right" style="[^"]+">78\.5<\/td><\/tr><\/tbody><\/table>/);
  assert.ok(!/class=/.test(html), html);
  assert.equal(toEmailHtml([{ type: 'heatmap', cells: [] }]), toEmailHtml([]));
});

test('chat: an aligned grid in a code fence', () => {
  for (const flavor of ['slack', 'discord']) {
    const [msg] = toChatMessages([HEAT], { flavor });
    assert.ok(msg.startsWith('```\n') && msg.endsWith('\n```'), msg);
    assert.ok(msg.includes('\nMon  1   2     3   4   10\n'), msg);
    assert.ok(msg.includes('\nΣ    15  18.5  21  24  78.5\n'), msg);
  }
});

test('a heatmap of over 20 columns and fewer rows is written turned, with a note', () => {
  const md = toMarkdown([WIDE]);
  assert.ok(md.includes(HEAT_TURNED), md);
  assert.ok(md.includes('| | north | south |'), md);
  assert.ok(md.includes('| w1 | 0 | 0 |'), md);
  assert.ok(md.includes('| w25 | 24 | 48 |'), md);
  const text = toPlainText([WIDE]);
  assert.ok(text.includes(HEAT_TURNED) && /^w25 +24 +48$/m.test(text), text);
  assert.ok(toEmailHtml([WIDE]).includes(HEAT_TURNED));
  assert.ok(toChatMessages([WIDE], { flavor: 'slack' })[0].includes(HEAT_TURNED));
  // As many rows as columns: not turned.
  const square = { type: 'heatmap', cells: Array.from({ length: 21 }, () => Array.from({ length: 21 }, () => 1)) };
  assert.ok(!toMarkdown([square]).includes(HEAT_TURNED));
});
