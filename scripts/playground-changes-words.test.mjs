// The Changes tab's summary also counts the words added and removed: the changed runs of each text
// field, plus all the text of an added or removed block, so a one-comma edit and a rewritten
// paragraph no longer read the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf } from './playground/changes.js';

const OPENED = {
  blocks: [
    { type: 'heading', id: 'h', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', id: 'p', text: 'old words' },
    { type: 'paragraph', id: 'q', text: 'Boats leave at one.' },
  ],
};
const BASE = JSON.stringify(OPENED);
const edited = (edit) => {
  const doc = structuredClone(OPENED);
  edit(doc);
  return doc;
};

test('a rewritten paragraph counts the words it gained and lost', () => {
  const shown = changesOf(BASE, edited((doc) => (doc.blocks[1].text = 'three new terms')));
  assert.equal(shown.summary, '0 added, 0 removed, 0 moved, 1 changed · 3 words added, 2 removed');
});

test('an added paragraph counts all its words as added, a removed one as removed', () => {
  const added = changesOf(BASE, edited((doc) => doc.blocks.push({ type: 'paragraph', id: 'n', text: 'Ferries run till dusk.' })));
  assert.equal(added.summary, '1 added, 0 removed, 0 moved, 0 changed · 4 words added, 0 removed');
  const removed = changesOf(BASE, edited((doc) => doc.blocks.splice(2, 1)));
  assert.equal(removed.summary, '0 added, 1 removed, 0 moved, 0 changed · 0 words added, 4 removed');
});

test('a moved block adds no words', () => {
  const shown = changesOf(BASE, edited((doc) => (doc.blocks = [doc.blocks[2], doc.blocks[0], doc.blocks[1]])));
  assert.equal(shown.summary, '0 added, 0 removed, 1 moved, 0 changed');
});

test('a change with no text in it has no words part', () => {
  const shown = changesOf(BASE, edited((doc) => (doc.blocks[0].level = 2)));
  assert.equal(shown.summary, '0 added, 0 removed, 0 moved, 1 changed');
});
