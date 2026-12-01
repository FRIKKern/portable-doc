// The playground's Blocks tab: treeOf lists the doc's blocks as `portable-doc tree` does, each
// with the JSON pointer of the block, so a click selects it in the editor through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { tree } from '../packages/cli/commands/tree.js';
import { treeOf } from './playground/tree.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));

test('treeOf lists every block as portable-doc tree does, and each path selects its block', () => {
  const shown = treeOf(starter);
  assert.ok(shown.rows.length > 0, 'the starter doc has blocks');
  assert.equal(shown.more, 0);
  assert.deepEqual(shown.rows, tree(starter.blocks));
  const text = JSON.stringify(starter, null, 2);
  for (const row of shown.rows) {
    const range = rangeOfPointer(text, row.path);
    assert.ok(range, row.path);
    assert.ok(text.slice(range.start, range.end).includes(`"type": ${JSON.stringify(row.type)}`), `${row.path} selects a ${row.type} block`);
  }
});

test('treeOf points into a bare blocks array, caps the list and counts the rest', () => {
  const doc = [
    { type: 'heading', id: 'top', level: 2, children: [{ type: 'text', value: 'Tides' }] },
    { type: 'paragraph', children: [{ type: 'text', value: 'High and low.' }] },
    { type: 'paragraph', children: [{ type: 'text', value: 'Twice a day.' }] },
  ];
  assert.deepEqual(treeOf(doc).rows.map((r) => [r.path, r.id]), [['/0', 'top'], ['/1', null], ['/2', null]]);
  const capped = treeOf({ blocks: doc }, 2);
  assert.deepEqual(capped.rows.map((r) => r.path), ['/blocks/0', '/blocks/1']);
  assert.equal(capped.more, 1);
  assert.deepEqual(treeOf('not a doc'), { rows: [], more: 0 });
});
