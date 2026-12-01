// The playground's Changes tab: the editor's doc against the doc it was opened from, block by
// block, through changesOf, the pure helper the tab shows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf, valueText } from './playground/changes.js';

const pretty = (value) => JSON.stringify(value, null, 2);
const OPENED = pretty({
  blocks: [
    { type: 'heading', level: 1, id: 'intro', text: 'Harbour notes' },
    { type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' },
  ],
});

test('one edited heading shows as one changed block', () => {
  const edited = OPENED.replace('Harbour notes', 'Harbour log');
  const result = changesOf(OPENED, edited);
  assert.equal(result.state, 'changed');
  assert.equal(result.line, 'Since you opened it: 1 changed.');
  assert.equal(result.changes.length, 1);
  const [change] = result.changes;
  assert.deepEqual([change.kind, change.type, change.id, change.from, change.to], ['changed', 'heading', 'intro', 0, 0]);
  assert.deepEqual(change.fields, [{ path: 'text', words: [{ op: '=', text: 'Harbour ' }, { op: '-', text: 'notes' }, { op: '+', text: 'log' }] }]);
});

test('an unchanged doc says nothing changed', () => {
  const same = changesOf(OPENED, OPENED);
  assert.deepEqual(same, { base: OPENED, state: 'same', line: 'Nothing changed since you opened it.', changes: [], stale: false });
  // Laid out differently, the same doc is still unchanged.
  assert.equal(changesOf(OPENED, JSON.stringify(JSON.parse(OPENED))).state, 'same');
});

test('no base says so in one line, and a doc that does not parse keeps the last result, marked stale', () => {
  const none = changesOf(null, OPENED);
  assert.equal(none.state, 'none');
  assert.match(none.line, /^Nothing to compare with/);
  const last = changesOf(OPENED, OPENED.replace('noon', 'dusk'));
  const broken = changesOf(OPENED, '{ "blocks": [', last);
  assert.deepEqual(broken, { ...last, stale: true });
  // A last result for another base is not kept.
  assert.equal(changesOf(pretty({ blocks: [] }), '{', last).state, 'none');
  assert.equal(changesOf(OPENED, '{', null).state, 'none');
});

test('added, removed and moved blocks are named, and a long value is cut', () => {
  const doc = JSON.parse(OPENED);
  const next = { blocks: [doc.blocks[1], doc.blocks[0], { type: 'divider' }] };
  const kinds = changesOf(OPENED, pretty(next)).changes.map((change) => change.kind);
  assert.ok(kinds.includes('moved') && kinds.includes('added'), kinds.join(' '));
  assert.ok(changesOf(OPENED, pretty({ blocks: [doc.blocks[0]] })).changes.some((change) => change.kind === 'removed' && change.id === 'tide'));
  assert.equal(valueText(undefined), '(none)');
  assert.equal(valueText(2), '2');
  assert.equal(valueText('x'.repeat(200)), `"${'x'.repeat(119)}…`);
});
