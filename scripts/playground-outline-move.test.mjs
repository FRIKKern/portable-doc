// The playground's Outline moves a whole section: the heading and every block under it up to the
// next heading of the same or a higher level, only among same-level siblings in the same blocks array.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { asDoc, diffDocs } from '../packages/cli/diff-core.js';
import { moveSection, stepSection } from './playground/outline.js';

const DOC = {
  blocks: [
    { type: 'paragraph', id: 'lead', text: 'Notes for the season.' },
    { type: 'heading', id: 'a', level: 2, text: 'Tides' },
    { type: 'paragraph', id: 'a1', text: 'The tide turns at noon.' },
    { type: 'heading', id: 'b', level: 2, text: 'Moorings' },
    { type: 'paragraph', id: 'b1', text: 'Buoys sit in the east bay.' },
    { type: 'heading', id: 'b2', level: 3, text: 'Fees' },
    { type: 'paragraph', id: 'b3', text: 'Ten a night.' },
    { type: 'heading', id: 'c', level: 2, text: 'Fuel' },
    { type: 'paragraph', id: 'c1', text: 'Diesel at the north pier.' },
  ],
};
const ids = (doc) => doc.blocks.map((b) => b.id);

test('moving the second of three h2 sections above the first moves its blocks with it and nothing else', () => {
  const moved = moveSection(DOC, '/blocks/3', '/blocks/1');
  assert.deepEqual(ids(moved.doc), ['lead', 'b', 'b1', 'b2', 'b3', 'a', 'a1', 'c', 'c1']);
  assert.equal(moved.path, '/blocks/1');
  assert.equal(moved.blocks, 4);
  assert.deepEqual(stepSection(DOC, '/blocks/3', -1), moved, 'Move up is the same move');
  assert.deepEqual(ids(DOC), ['lead', 'a', 'a1', 'b', 'b1', 'b2', 'b3', 'c', 'c1'], 'the doc it was given stays as it was');
});

test('moving down lands after the next sibling section, and the heading path follows it', () => {
  const moved = stepSection(DOC, '/blocks/1', 1);
  assert.deepEqual(ids(moved.doc), ['lead', 'b', 'b1', 'b2', 'b3', 'a', 'a1', 'c', 'c1']);
  assert.equal(moved.path, '/blocks/5');
  assert.deepEqual(moveSection(DOC, '/blocks/1', '/blocks/3'), moved, 'a drop on the next sibling is the same move');
  assert.deepEqual(ids(moveSection(DOC, '/blocks/1', '/blocks/7').doc), ['lead', 'b', 'b1', 'b2', 'b3', 'c', 'c1', 'a', 'a1']);
});

test('an h3 cannot move past its parent h2, nor onto an h2, and the ends refuse to step', () => {
  // Fees (h3, /blocks/5) is the only section under Moorings; Fuel (h2) ends it.
  assert.match(moveSection(DOC, '/blocks/5', '/blocks/7').error ?? '', /^an h3 section/);
  assert.match(stepSection(DOC, '/blocks/5', 1).error ?? '', /last section/);
  assert.match(stepSection(DOC, '/blocks/5', -1).error ?? '', /first section/);
  const twoParents = { blocks: [...DOC.blocks.slice(0, 3), { type: 'h3', id: 'a3', text: 'Charts' }, ...DOC.blocks.slice(3)] };
  assert.match(moveSection(twoParents, '/blocks/6', '/blocks/3').error ?? '', /within the section above it/);
  assert.match(stepSection(DOC, '/blocks/1', -1).error ?? '', /first section/);
  assert.match(stepSection(DOC, '/blocks/7', 1).error ?? '', /last section/);
  assert.match(moveSection(DOC, '/blocks/2', '/blocks/1').error ?? '', /not a heading/);
});

test('a section in a callout body moves only within that body', () => {
  const doc = {
    blocks: [
      { type: 'heading', id: 'top', level: 2, text: 'Harbour' },
      { type: 'callout', id: 'box', tone: 'info', slots: { body: [{ type: 'h2', id: 'x', text: 'Gates' }, { type: 'paragraph', id: 'x1', text: 'Open at six.' }, { type: 'h2', id: 'y', text: 'Cranes' }] } },
    ],
  };
  const moved = stepSection(doc, '/blocks/1/slots/body/2', -1);
  assert.deepEqual(moved.doc.blocks[1].slots.body.map((b) => b.id), ['y', 'x', 'x1']);
  assert.equal(moved.path, '/blocks/1/slots/body/0');
  assert.equal(moved.doc.blocks[0].id, 'top');
  assert.match(moveSection(doc, '/blocks/1/slots/body/0', '/blocks/0').error ?? '', /among the blocks it sits in/);
});

test('the move gives a doc that validates, and diff reports moved blocks only', () => {
  assert.equal(validate(DOC).ok, true);
  for (const [path, to] of [['/blocks/3', '/blocks/1'], ['/blocks/1', '/blocks/7']]) {
    const { doc } = moveSection(DOC, path, to);
    assert.equal(validate(doc).ok, true, `${path} onto ${to}`);
    const { summary } = diffDocs(asDoc(DOC), asDoc(doc));
    assert.equal(summary.added + summary.removed + summary.changed, 0, `${path} onto ${to}`);
    assert.ok(summary.moved > 0, `${path} onto ${to}`);
  }
});
