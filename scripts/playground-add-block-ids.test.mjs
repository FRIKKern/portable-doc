// The playground's Add block menu keeps block ids unique against nested blocks too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { appendBlock } from './playground/editing.js';

const intro = { type: 'section', id: 'intro', title: 'Intro', blocks: [] };

test('an id a nested block holds gets -2, and the doc still validates', () => {
  const text = JSON.stringify({ blocks: [{ type: 'section', title: 'Outer', blocks: [{ type: 'section', id: 'intro', title: 'Inner', blocks: [] }] }] });
  const doc = JSON.parse(appendBlock(text, intro).text);
  assert.equal(doc.blocks[1].id, 'intro-2');
  assert.deepEqual(validate(doc), { ok: true });
});

test('a top-level clash still gives -2', () => {
  const doc = JSON.parse(appendBlock(JSON.stringify({ blocks: [intro] }), intro).text);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['intro', 'intro-2']);
  assert.deepEqual(validate(doc), { ok: true });
});

test('a block without an id stays without one', () => {
  const text = JSON.stringify({ blocks: [{ type: 'section', title: 'Outer', blocks: [{ type: 'divider', id: 'intro' }] }] });
  const doc = JSON.parse(appendBlock(text, { type: 'divider' }).text);
  assert.equal(Object.hasOwn(doc.blocks[1], 'id'), false);
});
