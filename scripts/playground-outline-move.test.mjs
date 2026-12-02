// The playground Outline moves a heading's whole section among its siblings: the heading and each
// block under it up to the next heading of the same or a higher level, as packages/text/section.js
// cuts it, only past headings of its own level under the same parent, so nesting stays valid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { asDoc, diffDocs } from '../packages/cli/diff-core.js';
import { moveSection, siblingsOf } from './playground/outline.js';

const h = (level, text) => ({ type: 'heading', level, text });
const p = (text) => ({ type: 'paragraph', text });
const DOC = {
  blocks: [
    p('Intro.'),
    h(2, 'Tides'),
    p('The tide turns at noon.'),
    h(3, 'Spring tides'),
    p('Twice a month.'),
    h(3, 'Neap tides'),
    p('In between.'),
    h(2, 'Boats'),
    p('Boats leave at one.'),
    p('Moor them well.'),
    h(2, 'Fuel'),
    p('Diesel at the pier.'),
  ],
};
const texts = (blocks) => blocks.map((b) => b.text);

test('moving the second of three h2 sections above the first moves its blocks with it and nothing else', () => {
  const before = structuredClone(DOC);
  const moved = moveSection(DOC, '/blocks/7', 'up');
  assert.equal(moved.error, undefined);
  assert.deepEqual(texts(moved.doc.blocks), [
    'Intro.',
    'Boats',
    'Boats leave at one.',
    'Moor them well.',
    'Tides',
    'The tide turns at noon.',
    'Spring tides',
    'Twice a month.',
    'Neap tides',
    'In between.',
    'Fuel',
    'Diesel at the pier.',
  ]);
  assert.equal(moved.path, '/blocks/1', 'the heading path follows the heading');
  assert.deepEqual(DOC, before, 'the doc passed in is left as it was');
  // A drag onto a sibling below lands after that sibling's section; down is the same as one step.
  assert.deepEqual(moveSection(DOC, '/blocks/1', '/blocks/7').doc, moveSection(DOC, '/blocks/7', 'up').doc);
  assert.deepEqual(texts(moveSection(DOC, '/blocks/1', '/blocks/10').doc.blocks).slice(1, 4), ['Boats', 'Boats leave at one.', 'Moor them well.']);
  assert.deepEqual(moveSection(DOC, '/blocks/1', 'down').doc, moved.doc);
});

test('an h3 moves only among the h3s under its own h2; past its parent h2 is refused', () => {
  const moved = moveSection(DOC, '/blocks/5', 'up');
  assert.deepEqual(texts(moved.doc.blocks).slice(1, 7), ['Tides', 'The tide turns at noon.', 'Neap tides', 'In between.', 'Spring tides', 'Twice a month.']);
  assert.equal(moved.path, '/blocks/3');
  assert.match(moveSection(DOC, '/blocks/5', 'down').error, /same level/);
  assert.match(moveSection(DOC, '/blocks/3', 'up').error, /same level/);
  assert.match(moveSection(DOC, '/blocks/5', '/blocks/7').error, /own level under the same parent/);
  assert.match(moveSection(DOC, '/blocks/1', '/blocks/3').error, /own level/);
  assert.match(moveSection(DOC, '/blocks/2', 'up').error, /not a heading/);
  assert.match(moveSection(DOC, '/blocks/99', 'up').error, /not a heading/);
  assert.deepEqual(
    siblingsOf(DOC, '/blocks/3').map((s) => s.path),
    ['/blocks/3', '/blocks/5'],
  );
});

test('a section inside a callout body moves only within that body', () => {
  const doc = {
    blocks: [
      h(2, 'Outside'),
      { type: 'callout', tone: 'info', slots: { body: [h(2, 'One'), p('a'), h(2, 'Two'), p('b')] } },
    ],
  };
  const moved = moveSection(doc, '/blocks/1/slots/body/2', 'up');
  assert.deepEqual(texts(moved.doc.blocks[1].slots.body), ['Two', 'b', 'One', 'a']);
  assert.equal(moved.path, '/blocks/1/slots/body/0');
  assert.match(moveSection(doc, '/blocks/1/slots/body/0', '/blocks/0').error, /own level/);
  assert.match(moveSection(doc, '/blocks/0', 'down').error, /same level/);
});

test('the moved doc validates, and diff reports moved blocks, none added, removed or changed', () => {
  const doc = { blocks: DOC.blocks.map((b, i) => ({ ...b, id: `b${i}` })) };
  assert.equal(validate(doc).ok, true);
  const moved = moveSection(doc, '/blocks/10', '/blocks/1');
  assert.equal(validate(moved.doc).ok, true);
  const { summary } = diffDocs(asDoc(doc), asDoc(moved.doc));
  assert.equal(summary.added, 0);
  assert.equal(summary.removed, 0);
  assert.equal(summary.changed, 0);
  assert.ok(summary.moved >= 2, `the Fuel section's two blocks show as moved (${summary.moved})`);
  // A bare blocks array moves the same way, at /<n>.
  assert.deepEqual(moveSection(doc.blocks, '/10', '/1').doc, moved.doc.blocks);
});
