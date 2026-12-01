// The omitTypes option: blocks of the named types are left out at any depth, in toMarkdown and
// toPlainText, as the React renderer's omitTypes does; not an array of strings, or round-trip, throws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const warn = (value) => ({ type: 'callout', tone: 'warning', content: [{ type: 'text', value }] });
const doc = [
  para('Before it all.'),
  warn('Top-level warning.'),
  { type: 'section', title: 'Inside', blocks: [para('Kept in the section.'), warn('Nested warning.')] },
];

for (const [name, write] of [['toMarkdown', toMarkdown], ['toPlainText', toPlainText]]) {
  test(`${name}: omitTypes ['callout'] drops a top-level callout and one in a section, keeping the rest`, () => {
    assert.ok(write(doc).includes('Nested warning.'));
    const out = write(doc, { omitTypes: ['callout'] });
    for (const s of ['Before it all.', 'Inside', 'Kept in the section.']) assert.ok(out.includes(s), s);
    assert.ok(!out.includes('Top-level warning.') && !out.includes('Nested warning.'), out);
  });

  test(`${name}: omitTypes [] writes the doc as before`, () => {
    assert.equal(write(doc, { omitTypes: [] }), write(doc));
  });

  test(`${name}: omitTypes not an array of strings is a TypeError`, () => {
    assert.throws(() => write(doc, { omitTypes: 'callout' }), TypeError);
    assert.throws(() => write(doc, { omitTypes: ['callout', 3] }), TypeError);
  });
}

test('toMarkdown: round-trip mode refuses omitTypes', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', omitTypes: ['callout'] }), TypeError);
});
