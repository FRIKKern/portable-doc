import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { example } from '../cli/type-example.js';
import { callTool } from './tools.js';

const detail = async (type) => {
  const reply = await callTool({}, 'blocks', { type });
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks { type } gives the smallest valid block, as types --example builds it', async () => {
  const got = await detail('heading');
  assert.ok(got.minimal);
  assert.deepEqual(got.minimal, example('heading').block);
  assert.equal(validate({ blocks: [got.minimal] }).ok, true);
});

test('an alias gives the smallest block of the type it stands for', async () => {
  const got = await detail('h2');
  assert.equal(got.aliasOf, 'heading');
  assert.deepEqual(got.minimal, example('heading').block);
});

test('every listed type gives a block that validates, or null', async () => {
  const list = (await callTool({}, 'blocks', {})).structuredContent;
  assert.ok(list.blocks.length > 0);
  for (const { type } of list.blocks) {
    const { minimal } = await detail(type);
    if (minimal === null) continue;
    assert.equal(minimal.type, type);
    assert.equal(validate({ blocks: [minimal] }).ok, true, type);
  }
});
