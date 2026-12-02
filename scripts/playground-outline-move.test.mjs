// The playground's Outline moves a whole section: a heading and every block under it up to the next
// heading of the same or a higher level, only among the sections of its level under the same heading.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { diffDocs } from '../packages/cli/diff-core.js';
import { moveSection } from './playground/outline.js';

const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour' },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', text: 'High at noon.' },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'paragraph', text: 'Buoys by the pier.' },
    { type: 'heading', level: 3, text: 'Fees' },
    { type: 'paragraph', text: 'Ten a night.' },
    { type: 'heading', level: 2, text: 'Fuel' },
    { type: 'paragraph', text: 'Diesel only.' },
  ],
};
const TEXT = JSON.stringify(DOC, null, 2);
const words = (doc) => doc.blocks.map((b) => b.text);

test('moving the second of three h2 sections up puts its blocks above the first and nothing else moves', () => {
  const moved = moveSection(TEXT, '/blocks/3', 'up');
  assert.equal(moved.error, undefined);
  const doc = JSON.parse(moved.json);
  assert.deepEqual(words(doc), ['Harbour', 'Moorings', 'Buoys by the pier.', 'Fees', 'Ten a night.', 'Tides', 'High at noon.', 'Fuel', 'Diesel only.']);
  assert.equal(moved.path, '/blocks/1', 'the selection follows the heading');
  assert.equal(moved.blocks, 4);
  assert.equal(moved.heading, 'Moorings');
  assert.equal(TEXT.slice(0, moved.start) + moved.replacement + TEXT.slice(moved.end), moved.json, 'one span replaced');
  assert.equal(moved.json, JSON.stringify(doc, null, 2), 'the layout is kept');
});

test('the moved doc validates and diff reports moved blocks, nothing added, removed or changed', () => {
  const doc = JSON.parse(moveSection(TEXT, '/blocks/3', 'up').json);
  assert.deepEqual(validate(doc), { ok: true });
  const { summary } = diffDocs(DOC, doc);
  assert.equal(summary.added + summary.removed + summary.changed, 0);
  assert.ok(summary.moved > 0);
});

test('down and a drop on a sibling heading move the same way', () => {
  assert.deepEqual(words(JSON.parse(moveSection(TEXT, '/blocks/1', 'down').json)).slice(1, 5), ['Moorings', 'Buoys by the pier.', 'Fees', 'Ten a night.']);
  const dropped = moveSection(TEXT, '/blocks/1', '/blocks/7');
  assert.deepEqual(words(JSON.parse(dropped.json)).slice(1), ['Moorings', 'Buoys by the pier.', 'Fees', 'Ten a night.', 'Fuel', 'Diesel only.', 'Tides', 'High at noon.']);
  assert.equal(dropped.path, '/blocks/7');
});

test("an h3 cannot move past its parent h2's end, nor onto a heading of another level", () => {
  assert.match(moveSection(TEXT, '/blocks/5', 'down').error, /last section of its level/);
  assert.match(moveSection(TEXT, '/blocks/5', 'up').error, /first section of its level/);
  assert.match(moveSection(TEXT, '/blocks/5', '/blocks/7').error, /only among the headings of its level/);
  assert.match(moveSection(TEXT, '/blocks/0', 'down').error, /last section/);
  assert.match(moveSection(TEXT, '/blocks/2', 'up').error, /no heading/);
});

test("a section in a callout's body moves only within that body", () => {
  const text = JSON.stringify({
    blocks: [
      { type: 'heading', level: 2, text: 'Outside' },
      { type: 'callout', tone: 'info', slots: { body: [{ type: 'h2', text: 'Inner A' }, { type: 'paragraph', text: 'a' }, { type: 'h2', text: 'Inner B' }] } },
    ],
  });
  const moved = moveSection(text, '/blocks/1/slots/body/2', 'up');
  assert.deepEqual(JSON.parse(moved.json).blocks[1].slots.body.map((b) => b.text), ['Inner B', 'Inner A', 'a']);
  assert.equal(moved.path, '/blocks/1/slots/body/0');
  assert.match(moveSection(text, '/blocks/1/slots/body/0', '/blocks/0').error, /only among/);
  assert.match(moveSection('{ "blocks": [', '/blocks/0', 'down').error, /does not parse/);
});
