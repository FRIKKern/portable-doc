// The playground's Outline lists a doc's headings, nested ones too, each with the JSON pointer of
// its block; clicking one selects that block in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headingsOf } from './playground/outline.js';
import { rangeOfPointer } from './playground/parse.js';

const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', text: 'The tide turns at noon.' },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', text: 'Boats.' }, { type: 'h2', text: 'Moorings' }] } },
  ],
};

test('headingsOf lists nested headings with JSON pointers', () => {
  const headings = headingsOf(DOC);
  assert.deepEqual(headings, [
    { level: 1, text: 'Harbour notes', path: '/blocks/0', id: null, number: '1' },
    { level: 2, text: 'Moorings', path: '/blocks/2/slots/body/1', id: null, number: '1.1' },
  ]);
  const text = JSON.stringify(DOC, null, 2);
  for (const heading of headings) {
    const range = rangeOfPointer(text, heading.path);
    assert.ok(range, heading.path);
    const block = JSON.parse(text.slice(range.start, range.end));
    assert.equal(block.text, heading.text, `${heading.path} selects the heading's own block`);
  }
});

test('headingsOf gives an empty list for a doc without headings, and reads a bare blocks array', () => {
  assert.deepEqual(headingsOf({ blocks: [{ type: 'paragraph', text: 'Only words.' }] }), []);
  assert.deepEqual(headingsOf([{ type: 'h3', text: 'Fuel' }]), [{ level: 3, text: 'Fuel', path: '/0', id: null, number: '1' }]);
  assert.deepEqual(headingsOf('not a doc'), []);
});
