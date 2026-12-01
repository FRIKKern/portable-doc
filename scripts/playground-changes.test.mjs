// The playground's Changes tab: what differs between the doc the editor opened and its doc now.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf } from './playground/changes.js';

const opened = {
  title: 'Guide',
  blocks: [
    { type: 'heading', id: 'intro', level: 1, text: 'Getting started' },
    { type: 'paragraph', id: 'p1', text: 'Install the package first.' },
  ],
};
const base = JSON.stringify(opened, null, 2);

test('one edited heading shows as one changed block', () => {
  const edited = structuredClone(opened);
  edited.blocks[0].text = 'Getting going';
  const result = changesOf(base, edited);
  assert.equal(result.note, undefined);
  assert.equal(result.counts, '0 added, 0 removed, 0 moved, 1 changed');
  assert.deepEqual(result.changes, [
    {
      kind: 'changed',
      sign: '~',
      label: 'heading intro',
      fields: [{ path: 'text', words: [{ op: '=', text: 'Getting ' }, { op: '-', text: 'started' }, { op: '+', text: 'going' }] }],
    },
  ]);
});

test('an unchanged doc says nothing changed', () => {
  // Layout and key order are not changes: the same blocks compare equal.
  const same = { blocks: opened.blocks.map((b) => ({ ...b })), title: 'Guide' };
  assert.deepEqual(changesOf(base, same), { note: 'Nothing changed since the doc was opened.' });
  assert.deepEqual(changesOf(JSON.stringify(opened), opened), { note: 'Nothing changed since the doc was opened.' });
});

test('no base, or a base that is not a doc, says so in one line', () => {
  assert.match(changesOf(null, opened).note, /^Nothing to compare: open an example/);
  assert.match(changesOf('{"blocks":', opened).note, /^Nothing to compare: the doc it was opened from is not a doc/);
});

test('added, removed and other fields are listed with their values', () => {
  const edited = structuredClone(opened);
  edited.blocks[0].level = 2;
  edited.blocks.splice(1, 1, { type: 'divider', id: 'd1' });
  const { changes } = changesOf(base, edited);
  assert.deepEqual(changes.map((c) => [c.sign, c.label]), [['~', 'heading intro'], ['-', 'paragraph p1'], ['+', 'divider d1']]);
  assert.deepEqual(changes[0].fields, [{ path: 'level', from: '1', to: '2' }]);
});
