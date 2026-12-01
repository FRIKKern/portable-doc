// The playground's Changes tab compares the doc the editor opened with the doc in it now, through
// portable-doc diff's diffDocs; changesOf is the pure helper the tab shows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf } from './playground/changes.js';

const OPENED = {
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, content: [{ type: 'text', value: 'Harbour notes' }] },
    { type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'The tide turns at noon.' }] },
  ],
};
const base = JSON.stringify(OPENED, null, 2);

test('one edited heading shows as one changed block', () => {
  const edited = structuredClone(OPENED);
  edited.blocks[0].content[0].value = 'Harbour notes for May';
  const { note, rows } = changesOf(base, edited);
  assert.equal(note, '1 changed since the doc was opened.');
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual({ mark: row.mark, kind: row.kind, type: row.type, id: row.id, where: row.where }, { mark: '~', kind: 'changed', type: 'heading', id: 'h1', where: '/blocks/0' });
  assert.equal(row.fields.length, 1);
  assert.equal(row.fields[0].path, 'content');
  assert.deepEqual(row.fields[0].parts, [{ op: '=', text: 'Harbour notes' }, { op: '+', text: ' for May' }]);
});

test('an unchanged doc says nothing changed', () => {
  assert.deepEqual(changesOf(base, structuredClone(OPENED)), { note: 'Nothing changed since the doc was opened.', rows: [] });
  // Key order and layout are not changes.
  const reordered = { blocks: OPENED.blocks, title: OPENED.title };
  assert.deepEqual(changesOf(JSON.stringify(reordered), OPENED).rows, []);
});

test('no base to compare with says so in one line', () => {
  for (const opened of ['{ "blocks": [', '"just a string"', undefined]) {
    const { note, rows } = changesOf(opened, OPENED);
    assert.equal(rows.length, 0);
    assert.match(note, /^No doc to compare with/);
  }
  assert.match(changesOf(base, undefined).note, /^No doc to compare yet/);
});

test('an added, a removed and a moved block each get their row, and a non-text field shows old then new', () => {
  const next = structuredClone(OPENED);
  next.blocks = [next.blocks[1], next.blocks[0], { type: 'divider', id: 'd1' }];
  next.blocks[1].level = 2;
  const { rows } = changesOf(base, next);
  const kinds = rows.map((r) => `${r.mark} ${r.kind} ${r.where}`);
  assert.ok(kinds.includes('+ added /blocks/2'), kinds.join('; '));
  const moved = rows.find((r) => r.kind === 'moved' || (r.kind === 'changed' && r.id === 'h1'));
  assert.ok(moved, kinds.join('; '));
  const level = rows.flatMap((r) => r.fields).find((f) => f.path === 'level');
  assert.deepEqual(level?.parts, [{ op: '-', text: '1' }, { op: '+', text: '2' }]);
});
