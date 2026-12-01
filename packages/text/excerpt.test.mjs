import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt } from './index.js';

const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Release notes' },
    { type: 'paragraph', text: 'One two three four five six.' },
  ],
};

test('cuts at 5 words with an ellipsis', () => {
  assert.equal(toExcerpt(doc, { words: 5 }), 'Release notes One two three…');
  assert.equal(toExcerpt(doc, { words: 8 }), 'Release notes One two three four five six.', 'all of it: no ellipsis');
  assert.equal(toExcerpt(doc), 'Release notes One two three four five six.', 'default 40 words');
});

test('skips a code block', () => {
  const withCode = [
    { type: 'code', language: 'js', value: 'const secret = 1;' },
    { type: 'table', head: ['Col'], rows: [['cell']] },
    { type: 'toc', items: [{ text: 'Part', level: 2, anchor: 'part' }] },
    { type: 'divider' },
    { type: 'paragraph', text: 'Prose only.' },
  ];
  assert.equal(toExcerpt(withCode), 'Prose only.');
});

test('list markers are not words', () => {
  assert.equal(toExcerpt([{ type: 'list', items: ['alpha', 'beta'] }]), 'alpha beta');
});

test('an emoji or accent sequence is never split', () => {
  const family = '👩‍👩‍👧';
  const accent = 'é';
  assert.equal(toExcerpt([{ type: 'paragraph', text: `${family} ${accent} tail` }], { words: 2 }), `${family} ${accent}…`);
});

test('an empty doc gives an empty string', () => {
  assert.equal(toExcerpt([]), '');
  assert.equal(toExcerpt({ blocks: [] }), '');
  assert.equal(toExcerpt(null), '');
});

test('words 0 throws', () => {
  for (const bad of [0, 501, 1.5, '5', null, -1]) {
    assert.throws(() => toExcerpt(doc, { words: bad }), TypeError, String(bad));
  }
});
