import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { example } from '../cli/type-example.js';
import { callTool } from './tools.js';
import { blockDetail } from './catalog.js';

const blocks = async (args) => {
  const reply = await callTool({}, 'blocks', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks { type } gives minimal, the smallest block that passes validate', async () => {
  const got = await blocks({ type: 'heading' });
  assert.deepEqual(got.minimal, example('heading').block);
  assert.ok(Object.keys(got.minimal).length < Object.keys(got.example).length);
  assert.equal(validate({ blocks: [got.minimal] }).ok, true);
});

test("an alias gives the minimal block of the type it is an alias of", async () => {
  const got = await blocks({ type: 'h2' });
  assert.equal(got.aliasOf, 'heading');
  assert.deepEqual(got.minimal, example('heading').block);
});

test('every listed type and alias gives a minimal block that validates, or null', async () => {
  const list = await blocks({});
  const types = [...list.blocks, ...list.aliases].map((b) => b.type);
  assert.ok(types.length > 0);
  for (const type of types) {
    const { minimal } = await blocks({ type });
    if (minimal === null) continue;
    assert.equal(typeof minimal, 'object', type);
    assert.equal(validate({ blocks: [minimal] }).ok, true, type);
  }
});

test('a type the schema does not know gives minimal null', () => {
  const catalog = { blocks: { odd: {} }, aliases: {}, examples: new Map() };
  assert.equal(blockDetail(catalog, 'odd').minimal, null);
});
