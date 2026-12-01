import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { example } from '../cli/type-example.js';
import { blockDetail, loadCatalog } from './catalog.js';
import { callTool } from './tools.js';

const call = async (args) => {
  const reply = await callTool({}, 'blocks', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks { type } gives the smallest valid block, as types --example builds it', async () => {
  const got = await call({ type: 'heading' });
  assert.deepEqual(got.minimal, example('heading').block);
  assert.equal(validate({ blocks: [got.minimal] }).ok, true);
});

test('an alias gives the smallest block of the type it is an alias of', async () => {
  const got = await call({ type: 'h2' });
  assert.equal(got.aliasOf, 'heading');
  assert.deepEqual(got.minimal, example('heading').block);
});

test('the blocks/<type> resource detail carries the same minimal block', () => {
  assert.deepEqual(blockDetail(loadCatalog(), 'heading').minimal, example('heading').block);
});

test('every listed type gives a block that validates, or null', async () => {
  const list = await call({});
  const types = [...list.blocks, ...list.aliases].map((b) => b.type);
  assert.ok(types.length > 0);
  for (const type of types) {
    const { minimal } = await call({ type });
    if (minimal === null) continue;
    assert.equal(typeof minimal, 'object', type);
    assert.equal(validate({ blocks: [minimal] }).ok, true, type);
  }
});

test('a type types --example cannot build gives minimal null', () => {
  const catalog = { blocks: { odd: {} }, aliases: {}, examples: new Map() };
  assert.equal(blockDetail(catalog, 'odd').minimal, null);
});
