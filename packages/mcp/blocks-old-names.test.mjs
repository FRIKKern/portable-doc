import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { TABLE } from '../text/alias-table.js';
import { callTool } from './tools.js';
import { readResource } from './resources.js';

const spec = JSON.parse(fs.readFileSync(new URL('../../spec/blocks.schema.json', import.meta.url), 'utf8'));
const detail = async (type) => {
  const reply = await callTool({}, 'blocks', { type });
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks asciicast lists poster as an old name of posterAt, with its reason', async () => {
  const got = await detail('asciicast');
  assert.deepEqual(got.oldNames, [{ from: 'poster', to: 'posterAt', reason: TABLE.aliases['asciicast.poster'].reason }]);
  assert.ok(got.oldNames[0].reason.length > 0);
});

test('old names of a list item keep their path in the type', async () => {
  const got = await detail('list');
  assert.ok(got.oldNames.some((o) => o.from === 'items[].text' && o.to === 'items[].content'));
});

test('blocks heading lists each heading alias in aliasedBy with the level it sets', async () => {
  const want = Object.entries(spec.definitions.aliases).filter(([, a]) => a['x-alias-of'] === 'heading')
    .map(([type, a]) => ({ type, sets: a['x-set'] })).sort((a, b) => a.type.localeCompare(b.type));
  assert.ok(want.length > 0);
  const got = await detail('heading');
  assert.deepEqual(got.aliasedBy, want);
  assert.deepEqual(got.aliasedBy.find((a) => a.type === 'h2'), { type: 'h2', sets: { level: 2 } });
  assert.deepEqual(got.oldNames.map((o) => o.from), ['text']);
});

test('an alias reads the old names and aliases of the type it is an alias of', async () => {
  const got = await detail('h2');
  assert.deepEqual(got.oldNames, (await detail('heading')).oldNames);
  assert.deepEqual(got.aliasedBy, (await detail('heading')).aliasedBy);
});

test('a type with no old names or aliases gives empty lists', async () => {
  assert.ok(!Object.keys(TABLE.aliases).some((k) => k.startsWith('master-ref.')));
  const got = await detail('master-ref');
  assert.deepEqual(got.oldNames, []);
  assert.deepEqual(got.aliasedBy, []);
});

test('portable-doc://blocks/asciicast reads the same old names and aliases', async () => {
  const read = JSON.parse(readResource('portable-doc://blocks/asciicast').contents[0].text);
  const got = await detail('asciicast');
  assert.deepEqual(read.oldNames, got.oldNames);
  assert.deepEqual(read.aliasedBy, got.aliasedBy);
});
