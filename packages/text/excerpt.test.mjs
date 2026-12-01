import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt, toPlainText } from './index.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

test('cuts at 5 words with an ellipsis', () => {
  const doc = [{ type: 'heading', level: 1, text: 'Big news today' }, para('We shipped the new editor and it is fast.')];
  assert.equal(toExcerpt(doc, { words: 5 }), 'Big news today We shipped…');
  // A heading's words come first; a doc with no more words than asked has no ellipsis.
  assert.equal(toExcerpt(doc, { words: 12 }), 'Big news today We shipped the new editor and it is fast.');
  assert.equal(toExcerpt({ blocks: doc }, { words: 3 }), 'Big news today…');
});

test('skips a code block', () => {
  const doc = [
    para('Before'),
    { type: 'code', language: 'js', value: 'const secret = 1;' },
    { type: 'table', head: ['Name'], rows: [['Cell']] },
    { type: 'toc' },
    { type: 'divider' },
    { type: 'section', blocks: [{ type: 'code', value: 'nested()' }, para('After')] },
  ];
  assert.equal(toExcerpt(doc, { words: 10 }), 'Before After');
  // The same doc as plain text still shows its code.
  assert.ok(toPlainText(doc).includes('const secret = 1;'));
});

test('words 0 throws', () => {
  for (const options of [{ words: 0 }, { words: 501 }, { words: 2.5 }, { words: '5' }, {}, undefined]) {
    assert.throws(() => toExcerpt([para('Hello')], options), TypeError, JSON.stringify(options));
  }
  assert.equal(toExcerpt([para('Hello')], { words: 500 }), 'Hello');
});

test('an empty doc gives an empty string', () => {
  assert.equal(toExcerpt([], { words: 5 }), '');
  assert.equal(toExcerpt({ blocks: [{ type: 'divider' }] }, { words: 5 }), '');
  assert.equal(toExcerpt('nonsense', { words: 5 }), '');
});

test('an emoji or accent sequence is never split', () => {
  const doc = [para('Café \u{1F469}‍\u{1F469}‍\u{1F467} rocks hard')];
  assert.equal(toExcerpt(doc, { words: 2 }), 'Café \u{1F469}‍\u{1F469}‍\u{1F467}…');
});

test('a link keeps its words, a list its items, without addresses or markers', () => {
  const link = { type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'text', value: 'the docs', marks: [{ type: 'link', href: 'https://example.com' }] }, { type: 'text', value: ' now.' }] };
  const list = { type: 'list', ordered: true, items: ['First thing', 'Second thing'] };
  assert.equal(toExcerpt([link, list], { words: 20 }), 'Read the docs now. First thing Second thing');
});
