import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const doc = [
  { type: 'heading', level: 1, text: 'Title' },
  { type: 'h2', text: 'Part' },
  { type: 'paragraph', text: 'Body.' },
];

test('offset 1 turns # into ##', () => {
  assert.equal(toMarkdown(doc, { headingOffset: 1 }), '## Title\n\n### Part\n\nBody.\n');
  assert.equal(toMarkdown(doc, { headingOffset: 0 }), toMarkdown(doc), 'offset 0 is the default output');
  assert.equal(toMarkdown(doc), '# Title\n\n## Part\n\nBody.\n');
});

test('level 6 stays ######', () => {
  assert.equal(toMarkdown([{ type: 'heading', level: 6, text: 'Deep' }], { headingOffset: 1 }), '###### Deep\n');
  assert.equal(toMarkdown([{ type: 'heading', level: 3, text: 'Mid' }], { headingOffset: 5 }), '###### Mid\n');
});

test('round-trip with an offset throws', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', headingOffset: 1 }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', headingOffset: 0 }).markdown, 'string');
});

test('an offset that is not a whole number from 0 to 5 throws', () => {
  for (const bad of [-1, 6, 1.5, '1', null, true]) {
    assert.throws(() => toMarkdown(doc, { headingOffset: bad }), TypeError, String(bad));
  }
});

test('plain text ignores the offset', () => {
  assert.equal(toPlainText(doc, { headingOffset: 2 }), toPlainText(doc));
});
