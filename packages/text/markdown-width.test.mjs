import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

// Synthetic prose: ordinary words, a link and a code span.
const words = 'The quick brown fox jumps over the lazy dog while the night is still young and calm. ';
const long = words.repeat(3).trim();
const lines = (s) => s.replace(/\n$/, '').split('\n');
const wordsOf = (md) => toPlainText(fromMarkdown(md)).split(/\s+/).filter(Boolean);
// What would open a block at the head of a Markdown line.
const OPENS = /^(?:#|>|[-+*](?: |$)|\d{1,9}[.)](?: |$)|```|~~~)/;

const linked = [
  { type: 'text', value: `${long} See ` },
  { type: 'text', value: 'the guide to keeping docs in a repository', marks: [{ type: 'link', href: 'https://example.com/guide' }] },
  { type: 'text', value: ' and run ' },
  { type: 'text', value: 'portable-doc render --format markdown', marks: [{ type: 'code' }] },
  { type: 'text', value: ` before you commit. ${long}` },
];

const doc = [
  { type: 'paragraph', text: long },
  { type: 'paragraph', content: linked },
  { type: 'list', items: [long, 'short'] },
  { type: 'list', ordered: true, items: Array.from({ length: 10 }, (_, i) => (i === 9 ? long : `item ${i}`)) },
  { type: 'blockquote', text: long, cite: 'Someone' },
  { type: 'callout', tone: 'warning', text: long },
];

test('a 200-character paragraph has no line over 80', () => {
  assert.ok(long.length >= 200);
  const one = toMarkdown([{ type: 'paragraph', text: long }], { width: 80 });
  assert.ok(lines(one).length > 1, 'it wraps');
  assert.equal(lines(one).join(' '), long, 'it breaks only at spaces and keeps every word');
  const out = toMarkdown(doc, { width: 80 });
  for (const l of lines(out)) assert.ok(l.length <= 80, `too wide: ${JSON.stringify(l)}`);
  assert.match(out, /\n {2}\S/, 'a bullet item continues two cells in');
  assert.match(out, /\n> \S/, 'a quote wraps inside its "> "');
});

test('a wrapped line never starts with # or 1.', () => {
  const tricky = 'step 1. then # and - or > next 2) and + more ```x and ~~~ done';
  let wouldStart = false;
  for (let k = 1; k <= 80; k++) {
    const text = `${'a'.repeat(k)} ${`${tricky} `.repeat(4).trim()}`;
    const out = toMarkdown([{ type: 'paragraph', text }], { width: 80 });
    for (const l of lines(out)) assert.doesNotMatch(l, OPENS, `opens a block: ${JSON.stringify(l)}`);
    assert.deepEqual(fromMarkdown(out).map((b) => b.type), ['paragraph'], out);
    // Plain text's wrap has no such rule: the case does come up.
    if (lines(toPlainText([{ type: 'paragraph', text }], { width: 80 })).some((l) => OPENS.test(l))) wouldStart = true;
  }
  assert.ok(wouldStart, 'some offset puts a marker at a line start');
});

test('a link\'s text and a code span stay on one line', () => {
  const out = toMarkdown([{ type: 'paragraph', content: linked }], { width: 40 });
  assert.ok(lines(out).some((l) => l.includes('[the guide to keeping docs in a repository](https://example.com/guide)')), out);
  assert.ok(lines(out).some((l) => l.includes('`portable-doc render --format markdown`')), out);
});

test('fromMarkdown reads the wrapped text back as the same words', () => {
  for (const width of [20, 40, 80]) {
    const wrapped = toMarkdown(doc, { width });
    assert.notEqual(wrapped, toMarkdown(doc));
    assert.deepEqual(fromMarkdown(wrapped).map((b) => b.type), fromMarkdown(toMarkdown(doc)).map((b) => b.type), `width ${width}`);
    assert.deepEqual(wordsOf(wrapped), wordsOf(toMarkdown(doc)), `width ${width}`);
  }
});

test('headings, tables and code are never wrapped', () => {
  for (const b of [
    { type: 'heading', level: 2, text: long },
    { type: 'table', head: ['Name', 'Note'], rows: [['alpha', long], ['beta', 'b']] },
    { type: 'code', value: `${long}\n${long}` },
  ]) assert.equal(toMarkdown([b], { width: 20 }), toMarkdown([b]), b.type);
});

test('no width is today\'s Markdown; round-trip mode and a bad width throw', () => {
  assert.equal(toMarkdown(doc, {}), toMarkdown(doc));
  assert.equal(toMarkdown(doc, { width: undefined }), toMarkdown(doc));
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', width: 80 }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip' }).markdown, 'string');
  for (const width of [19, 1001, 40.5, '72', null, NaN, Infinity]) {
    assert.throws(() => toMarkdown(doc, { width }), TypeError, String(width));
  }
});
