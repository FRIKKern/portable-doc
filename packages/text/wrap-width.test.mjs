import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

// Synthetic prose: about 300 characters of ordinary words.
const words = 'The quick brown fox jumps over the lazy dog while the night is still young and calm. ';
const long = words.repeat(4).trim();
const url = 'https://example.com/' + 'a-very-long-path-segment/'.repeat(4) + 'end';
const cellWidth = (s) => [...s].reduce((n, c) => n + (/\p{Emoji_Presentation}|[一-鿿]/u.test(c) ? 2 : 1), 0);
const lines = (s) => s.replace(/\n$/, '').split('\n');

const doc = [
  { type: 'paragraph', text: long },
  { type: 'list', items: [long, 'short'] },
  { type: 'list', ordered: true, items: Array.from({ length: 10 }, (_, i) => (i === 9 ? long : `item ${i}`)) },
  { type: 'blockquote', text: long, cite: 'Someone' },
  { type: 'callout', tone: 'warning', text: long },
  { type: 'paragraph', text: `See ${url} for more.` },
  { type: 'code', value: 'x'.repeat(120) },
  { type: 'table', head: ['Name', 'Note'], rows: [['alpha', long], ['beta', 'b']] },
];

test('a 300-character paragraph at width 40 gives lines of at most 40 cells', () => {
  assert.ok(long.length >= 300);
  const out = toPlainText([{ type: 'paragraph', text: long }], { width: 40 });
  assert.ok(lines(out).length > 1, 'it wraps');
  for (const l of lines(out)) assert.ok(cellWidth(l) <= 40, `too wide: ${JSON.stringify(l)}`);
  assert.equal(lines(out).join(' '), long, 'it breaks only at spaces and keeps every word');
});

test('wide CJK characters count two cells', () => {
  const cjk = Array.from({ length: 30 }, () => '漢字').join(' ');
  const out = toPlainText([{ type: 'paragraph', text: cjk }], { width: 20 });
  for (const l of lines(out)) assert.ok(cellWidth(l) <= 20, `too wide: ${JSON.stringify(l)}`);
});

test('list items hang under their marker, quotes and callouts wrap', () => {
  const out = toPlainText(doc.slice(0, 5), { width: 40 });
  const prose = lines(out);
  for (const l of prose) assert.ok(cellWidth(l) <= 40, `too wide: ${JSON.stringify(l)}`);
  const first = prose.indexOf(prose.find((l) => l.startsWith('- The quick')));
  assert.match(prose[first + 1], /^ {2}\S/, 'a bullet item continues two cells in');
  const tenth = prose.findIndex((l) => l.startsWith('10. '));
  assert.match(prose[tenth + 1], /^ {4}\S/, 'item 10 continues four cells in');
  assert.ok(prose.some((l) => l.startsWith('Warning: The quick')), 'the callout keeps its label');
  assert.ok(prose.includes('— Someone'));
});

test('a long URL stays whole', () => {
  const out = toPlainText([{ type: 'paragraph', text: `See ${url} for more.` }], { width: 40 });
  assert.ok(lines(out).includes(url), out);
});

test('a table and a code block are unchanged', () => {
  for (const b of doc.slice(6)) assert.equal(toPlainText([b], { width: 40 }), toPlainText([b]));
});

test('no width gives today\'s output byte for byte; Markdown ignores width', () => {
  assert.equal(toPlainText(doc, {}), toPlainText(doc));
  assert.equal(toPlainText(doc, { width: undefined }), toPlainText(doc));
  assert.equal(toPlainText(doc, { width: 1000 }), toPlainText(doc), 'nothing here is that long');
  assert.equal(toMarkdown(doc, { width: 40 }), toMarkdown(doc));
});

test('width is a whole number from 20 to 1000, else a TypeError', () => {
  for (const width of [19, 1001, 40.5, '72', null, NaN, Infinity]) {
    assert.throws(() => toPlainText(doc, { width }), TypeError, String(width));
  }
  for (const width of [20, 1000]) assert.equal(typeof toPlainText(doc, { width }), 'string');
});
