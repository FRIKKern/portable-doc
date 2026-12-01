// The playground's Find pane: findIn lists the blocks whose plain text holds some words, as MCP find
// does, each with the JSON pointer of its block, so a click selects that block in the editor through
// rangeOfPointer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { MAX_MATCHES } from '../packages/mcp/find.js';
import { findIn } from './playground/find.js';
import { rangeOfPointer } from './playground/parse.js';

const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });

test('findIn lists a nested block holding the words, and its path selects that block in the JSON', () => {
  const nested = { type: 'list', items: [{ content: [{ type: 'text', value: 'Fuel' }], children: [para('The harbour dock opens at six.')] }] };
  const doc = { ...starter, blocks: [...starter.blocks, nested] };
  const path = `/blocks/${starter.blocks.length}/items/0/children/0`;
  const { list, more } = findIn(doc, 'HARBOUR   dock');
  assert.equal(more, 0);
  const hit = list.find((m) => m.path === path);
  assert.ok(hit, `lists ${path}: ${JSON.stringify(list)}`);
  assert.deepEqual([hit.type, hit.id, hit.snippet], ['paragraph', null, 'The harbour dock opens at six.']);
  const text = JSON.stringify(doc, null, 2);
  const range = rangeOfPointer(text, path);
  assert.ok(range, path);
  assert.ok(text.slice(range.start, range.end).includes('The harbour dock opens at six.'), `${path} selects the block holding the words`);
});

test('findIn lists nothing for blank words, points into a bare array, and counts past the cap', () => {
  assert.deepEqual(findIn(starter, ''), { list: [], more: 0 });
  assert.deepEqual(findIn(starter, '   \n '), { list: [], more: 0 });
  assert.deepEqual(findIn('not a doc', 'tide'), { list: [], more: 0 });
  const bare = [
    para('Boats leave at noon.'),
    para('The tide turns at noon.', 'tides'),
  ];
  assert.deepEqual(findIn(bare, 'tide').list.map((m) => [m.path, m.id]), [['/1', 'tides']]);
  const many = { blocks: Array.from({ length: MAX_MATCHES + 1 }, (_, i) => para(`Mooring ${i} is free.`)) };
  const capped = findIn(many, 'mooring');
  assert.equal(capped.list.length, 100);
  assert.equal(capped.more, 1);
  assert.equal(capped.list[99].path, '/blocks/99');
});
