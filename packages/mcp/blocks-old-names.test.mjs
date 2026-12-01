import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { TABLE } from '../text/alias-table.js';
import { callTool } from './tools.js';
import { readResource } from './resources.js';

const ALIASES = JSON.parse(fs.readFileSync(new URL('../../spec/blocks.schema.json', import.meta.url), 'utf8')).definitions.aliases;

const detail = async (type) => {
  const reply = await callTool({}, 'blocks', { type });
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks { type } lists each old field name with its current name and why', async () => {
  const got = await detail('asciicast');
  assert.deepEqual(got.oldNames, [{ from: 'poster', to: 'posterAt', reason: TABLE.aliases['asciicast.poster'].reason }]);
});

test('an old name inside a list item keeps its path in the block', async () => {
  const got = await detail('list');
  assert.ok(got.oldNames.some((o) => o.from === 'items[].text' && o.to === 'items[].content'));
});

test('blocks heading lists its h<n> spellings in aliasedBy with the level each sets', async () => {
  const got = await detail('heading');
  const spellings = Object.keys(ALIASES).filter((a) => ALIASES[a]['x-alias-of'] === 'heading').sort();
  assert.ok(spellings.length > 0);
  assert.deepEqual(got.aliasedBy, spellings.map((type) => ({ type, sets: { level: Number(type.slice(1)) } })));
  assert.deepEqual(got.aliasedBy[0], { type: 'h1', sets: { level: 1 } });
  assert.ok(got.oldNames.some((o) => o.from === 'text' && o.to === 'content'));
});

test('a type with no old names and no aliases gives empty lists', async () => {
  assert.ok(!Object.keys(TABLE.aliases).some((key) => key.startsWith('divider.')));
  const got = await detail('divider');
  assert.deepEqual(got.oldNames, []);
  assert.deepEqual(got.aliasedBy, []);
});

test('the blocks/<type> resource reads the same old names', async () => {
  const reply = await readResource('portable-doc://blocks/asciicast');
  const body = JSON.parse(reply.contents[0].text);
  assert.deepEqual(body.oldNames, (await detail('asciicast')).oldNames);
});
