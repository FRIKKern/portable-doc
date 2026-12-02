// The playground's Outline moves a heading with its section, among the same-level headings of its
// own list: sectionMove and moveSection on the doc, moveSectionIn on the editor's JSON text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { changesOf } from './playground/changes.js';
import { moveSection, moveSectionIn } from './playground/outline.js';

const DOC = {
  blocks: [
    { type: 'heading', id: 'tides', level: 2, text: 'Tides' },
    { type: 'paragraph', id: 'tides-p', text: 'The tide turns at noon.' },
    { type: 'heading', id: 'boats', level: 2, text: 'Boats' },
    { type: 'heading', id: 'moorings', level: 3, text: 'Moorings' },
    { type: 'paragraph', id: 'moorings-p', text: 'Twelve buoys.' },
    { type: 'heading', id: 'fuel', level: 2, text: 'Fuel' },
    { type: 'callout', id: 'note', tone: 'info', slots: { body: [{ type: 'h3', id: 'a', text: 'A' }, { type: 'h3', id: 'b', text: 'B' }] } },
  ],
};
const ids = (doc) => doc.blocks.map((b) => b.id);

test('moving the second of three h2 sections above the first moves its blocks with it and nothing else', () => {
  const moved = moveSection(DOC, '/blocks/2', 'up');
  assert.deepEqual(ids(moved.doc), ['boats', 'moorings', 'moorings-p', 'tides', 'tides-p', 'fuel', 'note']);
  assert.equal(moved.path, '/blocks/0');
  assert.deepEqual(moved.doc.blocks[6], DOC.blocks[6]);
  assert.deepEqual(ids(moveSection(DOC, '/blocks/0', '/blocks/2').doc), ['boats', 'moorings', 'moorings-p', 'tides', 'tides-p', 'fuel', 'note']);
  assert.deepEqual(ids(moveSection(DOC, '/blocks/2', 'down').doc), ['tides', 'tides-p', 'fuel', 'note', 'boats', 'moorings', 'moorings-p']);
  assert.equal(DOC.blocks[2].id, 'boats', 'the doc it was given stays as it was');
});

test("moving an h3 past its parent h2's end is refused, and a section in a callout moves only within it", () => {
  assert.match(moveSection(DOC, '/blocks/3', 'down').error, /already the last section/);
  assert.match(moveSection(DOC, '/blocks/3', 'up').error, /already the first section/);
  assert.match(moveSection(DOC, '/blocks/3', '/blocks/6/slots/body/0').error, /same-level headings/);
  assert.match(moveSection(DOC, '/blocks/1', 'up').error, /not a heading/);
  const inside = moveSection(DOC, '/blocks/6/slots/body/1', 'up');
  assert.deepEqual(inside.doc.blocks[6].slots.body.map((b) => b.id), ['b', 'a']);
  assert.equal(inside.path, '/blocks/6/slots/body/0');
});

test('the moved doc validates and diff reports moved blocks; the text move keeps the layout', () => {
  const moved = moveSection(DOC, '/blocks/2', 'up');
  assert.equal(validate(moved.doc).ok, true);
  const text = JSON.stringify(DOC, null, 2);
  const shown = changesOf(text, moved.doc);
  assert.match(shown.summary, /^0 added, 0 removed, [1-9][0-9]* moved, 0 changed/);
  assert.ok(shown.rows.every((row) => row.kind === 'moved'));
  const edit = moveSectionIn(text, '/blocks/2', 'up');
  const after = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
  assert.equal(after, JSON.stringify(moved.doc, null, 2));
  assert.equal(edit.path, '/blocks/0');
  assert.match(moveSectionIn('{"blocks": [', '/blocks/0', 'up').error, /does not parse/);
});
