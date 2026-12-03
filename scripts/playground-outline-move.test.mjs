// The playground Outline moves a whole section: a heading and its blocks up to the next heading of
// the same or a higher level, only among same-level headings under the same parent heading.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { moveSection, sectionMove } from './playground/outline.js';
import { changesOf } from './playground/changes.js';

const h = (level, id, text) => ({ type: 'heading', id, level, text });
const p = (id, text) => ({ type: 'paragraph', id, text });
const THREE = {
  title: 'Harbour notes',
  blocks: [
    p('intro', 'Read this first.'),
    h(2, 'tides', 'Tides'),
    p('t1', 'The tide turns at noon.'),
    h(2, 'fuel', 'Fuel'),
    p('f1', 'Diesel at the north pier.'),
    h(3, 'prices', 'Prices'),
    p('f2', 'Prices change weekly.'),
    h(2, 'moorings', 'Moorings'),
    p('m1', 'Ask the harbour master.'),
  ],
};
const TEXT = JSON.stringify(THREE, null, 2);
const ids = (doc) => doc.blocks.map((b) => b.id);
const moved = (text, path, where) => {
  const out = moveSection(text, path, where);
  assert.equal(out.error, undefined, out.error);
  assert.equal(text.slice(0, out.start) + out.replacement + text.slice(out.end), out.text);
  return { ...out, doc: JSON.parse(out.text) };
};

test('moving the second of three h2 sections above the first moves its blocks with it and nothing else', () => {
  for (const where of ['up', '/blocks/1']) {
    const out = moved(TEXT, '/blocks/3', where);
    assert.deepEqual(ids(out.doc), ['intro', 'fuel', 'f1', 'prices', 'f2', 'tides', 't1', 'moorings', 'm1']);
    assert.equal(out.path, '/blocks/1', 'the heading is followed to its new place');
    assert.equal(out.count, 4);
    assert.deepEqual(out.doc.blocks.map((b) => THREE.blocks.find((o) => o.id === b.id)), out.doc.blocks, 'each block is as it was');
    assert.equal(out.doc.title, THREE.title);
    assert.equal(out.text, JSON.stringify(out.doc, null, 2), 'the text keeps its layout');
  }
});

test('moving down, or dropping on a later heading, puts the section after that heading\'s section', () => {
  assert.deepEqual(ids(moved(TEXT, '/blocks/1', 'down').doc), ['intro', 'fuel', 'f1', 'prices', 'f2', 'tides', 't1', 'moorings', 'm1']);
  const out = moved(TEXT, '/blocks/1', '/blocks/7');
  assert.deepEqual(ids(out.doc), ['intro', 'fuel', 'f1', 'prices', 'f2', 'moorings', 'm1', 'tides', 't1']);
  assert.equal(out.path, '/blocks/7');
});

test('a heading does not move past its parent heading, nor past the first or last of its level', () => {
  assert.match(sectionMove(THREE, '/blocks/5', 'down').error, /already the last h3/);
  assert.match(sectionMove(THREE, '/blocks/5', 'up').error, /already the first h3/);
  assert.match(sectionMove(THREE, '/blocks/5', '/blocks/7').error, /only among the h3 headings/);
  assert.match(sectionMove(THREE, '/blocks/1', 'up').error, /already the first h2/);
  assert.match(sectionMove(THREE, '/blocks/7', 'down').error, /already the last h2/);
  assert.match(sectionMove(THREE, '/blocks/2', 'up').error, /no heading sits there/);
  const nested = { blocks: [h(2, 'a', 'A'), h(3, 'a1', 'A1'), p('x', 'x'), h(2, 'b', 'B'), h(3, 'b1', 'B1')] };
  assert.match(sectionMove(nested, '/blocks/1', '/blocks/4').error, /only among the h3 headings/, 'an h3 cannot move under another h2');
  assert.match(moveSection('{"blocks": [', '/blocks/0', 'up').error, /does not parse/);
});

test('the moved doc validates and the Changes tab shows moved blocks only', () => {
  const out = moved(TEXT, '/blocks/3', 'up');
  assert.deepEqual(validate(out.doc), { ok: true });
  const shown = changesOf(TEXT, out.doc);
  assert.ok(shown.rows.length > 0);
  assert.ok(shown.rows.every((row) => row.kind === 'moved' && row.fields.length === 0), JSON.stringify(shown.rows));
  assert.match(shown.summary, /^0 added, 0 removed, \d+ moved, 0 changed$/);
});

test('a section inside a callout body moves only within that body', () => {
  const doc = {
    blocks: [
      h(2, 'top', 'Top'),
      { type: 'callout', id: 'c', tone: 'info', slots: { body: [h(3, 'one', 'One'), p('o', 'o'), h(3, 'two', 'Two'), p('w', 'w')] } },
    ],
  };
  const text = JSON.stringify(doc, null, 2);
  const out = moved(text, '/blocks/1/slots/body/2', 'up');
  assert.deepEqual(out.doc.blocks[1].slots.body.map((b) => b.id), ['two', 'w', 'one', 'o']);
  assert.equal(out.path, '/blocks/1/slots/body/0');
  assert.deepEqual(validate(out.doc), { ok: true });
  assert.match(sectionMove(doc, '/blocks/1/slots/body/0', '/blocks/0').error, /only among/);
});
