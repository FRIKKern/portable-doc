// The playground's Find pane: findIn lists the blocks holding some words, nested ones too, as MCP
// find does, each with the JSON pointer of its block, so a click selects it through rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { findIn } from './playground/find.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const nested = { id: 'plans', type: 'list', items: [{ content: [{ type: 'text', value: 'Plans' }], children: [para('Our harbour fees are fair.', 'fees')] }] };

test('findIn finds a nested block, and its path selects text holding the words', () => {
  const doc = { ...starter, blocks: [...starter.blocks, nested] };
  const at = starter.blocks.length;
  const found = findIn(doc, 'HARBOUR  fees');
  assert.deepEqual(found.list.map((h) => [h.id, h.type, h.path]), [['plans', 'list', `/blocks/${at}`], ['fees', 'paragraph', `/blocks/${at}/items/0/children/0`]]);
  assert.equal(found.list[1].snippet, 'Our harbour fees are fair.');
  assert.equal(found.more, 0);
  const text = JSON.stringify(doc, null, 2);
  for (const hit of found.list) {
    const range = rangeOfPointer(text, hit.path);
    assert.ok(range, hit.path);
    assert.ok(text.slice(range.start, range.end).includes('Our harbour fees are fair.'), `${hit.path} selects the block holding the words`);
  }
});

test('findIn finds words in the starter doc', () => {
  const found = findIn(starter, 'phoenix, next, astro');
  assert.deepEqual(found.list.map((h) => h.type), ['callout']);
  assert.match(found.list[0].path, /^\/blocks\/\d+$/);
});

test('blank words list nothing', () => {
  for (const words of ['', '   ', '\n\t']) assert.deepEqual(findIn(starter, words), { list: [], more: 0 });
});

test('a bare blocks array gives /N paths', () => {
  const found = findIn([para('The tide turns.'), nested], 'tide');
  assert.deepEqual(found.list.map((h) => [h.id, h.path]), [[null, '/0']]);
  assert.deepEqual(findIn([para('a'), nested], 'fair').list.map((h) => h.path), ['/1', '/1/items/0/children/0']);
});

test('past 100 matching blocks findIn lists 100 and counts the rest', () => {
  const blocks = Array.from({ length: 101 }, (_, i) => para(`Tide note ${i}`));
  const found = findIn({ blocks }, 'tide note');
  assert.equal(found.list.length, 100);
  assert.equal(found.more, 1);
  assert.equal(found.list[99].path, '/blocks/99');
});
