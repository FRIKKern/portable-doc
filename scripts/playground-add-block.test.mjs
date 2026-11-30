// The playground's Add block menu: appendBlock adds a block to the doc's text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendBlock } from './playground/editing.js';

const callout = { type: 'callout', tone: 'warn', title: 'Heads up', content: [{ type: 'text', value: 'Body.' }] };

test('adds a callout to { blocks: [] }, keeping the indent and the last newline', () => {
  const added = appendBlock('{\n    "blocks": []\n}\n', callout);
  assert.equal(added.text, `${JSON.stringify({ blocks: [callout] }, null, 4)}\n`);
});

test('adds a callout to a bare array, one-line JSON staying on one line', () => {
  const added = appendBlock('[{"type":"divider"}]', callout);
  assert.equal(added.text, JSON.stringify([{ type: 'divider' }, callout]));
});

test('renames an id the doc already holds', () => {
  const badge = { type: 'pre-gate-badge', id: 'badge', label: 'Note' };
  const text = JSON.stringify({ blocks: [{ type: 'pre-gate-badge', id: 'badge' }, { type: 'pre-gate-badge', id: 'badge-2' }] });
  const added = JSON.parse(appendBlock(text, badge).text);
  assert.deepEqual(added.blocks.map((block) => block.id), ['badge', 'badge-2', 'badge-3']);
  assert.equal(badge.id, 'badge', 'the example block itself is left as it was');
  assert.equal(JSON.parse(appendBlock('[]', badge).text)[0].id, 'badge', 'a fresh id is kept');
});

test('refuses text that is not JSON, or a doc with no blocks list', () => {
  assert.match(appendBlock('{"blocks": [', callout).error, /^the JSON does not parse \(line 1, column 13: /);
  assert.equal(appendBlock('  ', callout).error, 'the JSON does not parse (the JSON is empty)');
  assert.equal(appendBlock('{"title": "x"}', callout).error, 'the doc has no blocks list to add to');
});
