// A heatmap in every text format is its numbers, never its colours: the column labels over each
// row's label and values, and with marginals a Σ column and row of sums (heatmapTable in
// blocks-data.js). Past 20 columns it is written turned, with a note.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const heat = (cols) => ({
  type: 'heatmap',
  marginals: true,
  rowLabels: ['North', 'South', '東京'],
  colLabels: Array.from({ length: cols }, (_, j) => `Q${j + 1}`),
  cells: [
    Array.from({ length: cols }, (_, j) => j + 1.5),
    Array.from({ length: cols }, (_, j) => j * 1000),
    Array.from({ length: cols }, (_, j) => j),
  ],
});
const doc = { blocks: [heat(4)] };
const wide = { blocks: [heat(25)] };

/** Terminal cells: a CJK character takes two. */
const cells = (s) => [...s].reduce((n, c) => n + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(c) ? 2 : 1), 0);

test('Markdown writes a table with labels, values and a totals row and column', () => {
  const md = toMarkdown(doc);
  assert.match(md, /^\| \| Q1 \| Q2 \| Q3 \| Q4 \| Σ \|$/m);
  assert.match(md, /^\| --- \| ---: \| ---: \| ---: \| ---: \| ---: \|$/m);
  assert.match(md, /^\| North \| 1\.5 \| 2\.5 \| 3\.5 \| 4\.5 \| 12 \|$/m);
  assert.match(md, /^\| South \| 0 \| 1000 \| 2000 \| 3000 \| 6000 \|$/m);
  assert.match(md, /^\| 東京 \| 0 \| 1 \| 2 \| 3 \| 6 \|$/m);
  assert.match(md, /^\| Σ \| 1\.5 \| 1003\.5 \| 2005\.5 \| 3007\.5 \| 6018 \|$/m);
  assert.doesNotMatch(md, /swapped/);
});

test('plain text writes an aligned grid within --width, a CJK label two cells wide', () => {
  const text = toPlainText(doc, { width: 50 }).trimEnd();
  const lines = text.split('\n');
  assert.equal(lines.length, 6);
  for (const l of lines) assert.ok(cells(l) <= 50, `over the width: ${l}`);
  // The numbers are right-aligned, so every line ends in the same cell.
  assert.equal(new Set(lines.map(cells)).size, 1, text);
  assert.match(lines[0], /Q1 +Q2 +Q3 +Q4 +Σ$/);
  assert.match(lines[3], /^South +0 +1000 +2000 +3000 +6000$/);
  assert.match(lines[4], /^東京 +0 +1 +2 +3 +6$/);
  assert.match(lines[5], /^Σ +1\.5 +1003\.5 +2005\.5 +3007\.5 +6018$/);
});

test('email writes an inline-styled table with every label and value', () => {
  const html = toEmailHtml(doc);
  assert.match(html, /<table role="presentation" style="[^"]+">/);
  assert.doesNotMatch(html, /class=/);
  const row = (tr) => [...tr.matchAll(/<t[hd] align="(?:left|right)" style="[^"]+">([^<]*)<\/t[hd]>/g)].map((m) => m[1]);
  const trs = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => row(m[1]));
  assert.deepEqual(trs, [
    ['', 'Q1', 'Q2', 'Q3', 'Q4', 'Σ'],
    ['North', '1.5', '2.5', '3.5', '4.5', '12'],
    ['South', '0', '1000', '2000', '3000', '6000'],
    ['東京', '0', '1', '2', '3', '6'],
    ['Σ', '1.5', '1003.5', '2005.5', '3007.5', '6018'],
  ]);
  assert.match(html, /<td align="right" style="[^"]*text-align:right">6018<\/td>/);
});

test('chat writes the grid in a code fence, its columns kept', () => {
  for (const flavor of ['slack', 'discord']) {
    const [message] = toChatMessages(doc, { flavor });
    assert.equal(message, `\`\`\`\n${toPlainText(doc).trimEnd()}\n\`\`\``, flavor);
  }
});

test('a 25-column heatmap is written turned, with a note', () => {
  for (const out of [toMarkdown(wide), toPlainText(wide), toEmailHtml(wide), toChatMessages(wide, { flavor: 'slack' }).join('\n')])
    assert.match(out, /Rows and columns swapped: 25 columns read as rows\./);
  const md = toMarkdown(wide);
  assert.match(md, /^\| \| North \| South \| 東京 \| Σ \|$/m);
  assert.match(md, /^\| Q25 \| 25\.5 \| 24000 \| 24 \| 24049\.5 \|$/m);
  assert.match(md, /^\| Σ \| 337\.5 \| 300000 \| 300 \| 300638 \|$/m);
  for (const l of toPlainText(wide, { width: 40 }).trimEnd().split('\n')) assert.ok(cells(l) <= 40, l);
  // Twenty columns still fit as they are.
  assert.doesNotMatch(toMarkdown({ blocks: [heat(20)] }), /swapped/);
});

test('a heatmap with no cells says so', () => {
  assert.equal(toPlainText({ blocks: [{ type: 'heatmap', cells: [] }] }).trim(), 'heatmap — no data');
  assert.equal(toEmailHtml({ blocks: [{ type: 'heatmap' }] }), toEmailHtml({ blocks: [] }));
});
