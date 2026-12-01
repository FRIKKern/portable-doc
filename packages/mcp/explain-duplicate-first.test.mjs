// A duplicate_block_id explanation names the first block with that id, so an agent renames the right one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;
const para = (id, text) => ({ id, type: 'paragraph', text });

test('a nested duplicate id points back at the top block that has it first', async () => {
  const doc = { blocks: [para('a', 'One.'), para('b', 'Two.'), { id: 's', type: 'section', blocks: [para('c', 'Three.'), para('a', 'Four.')] }] };
  const { errors, explanations } = await call('validate', { doc, explain: true });
  assert.deepEqual(errors.map((e) => [e.code, e.path]), [['duplicate_block_id', '/blocks/2/blocks/1/id']]);
  const [told] = explanations;
  assert.equal(told.first, '/blocks/0');
  assert.match(told.text, /The first block with this id is at block 1 \(paragraph, id "a"\)\.$/);
});

test('three blocks with one id give the first block for both later errors', async () => {
  const doc = { blocks: [para('a', 'One.'), para('a', 'Two.'), para('a', 'Three.')] };
  const { explanations } = await call('validate', { doc, explain: true });
  assert.deepEqual(explanations.map((e) => [e.path, e.first]), [['/blocks/1/id', '/blocks/0'], ['/blocks/2/id', '/blocks/0']]);
  for (const e of explanations) assert.match(e.text, /at block 1 \(paragraph, id "a"\)\.$/);
});

test('a bare blocks array points at the first block without /blocks', async () => {
  const { explanations } = await call('validate', { doc: [para('a', 'One.'), para('a', 'Two.')], explain: true });
  assert.equal(explanations[0].first, '/0');
});

test('explain without a doc gives first null, and other codes get no first', async () => {
  const errors = [{ code: 'duplicate_block_id', path: '/blocks/1/id' }, { code: 'unknown_block_type', path: '/blocks/0/type' }];
  const [dup, other] = (await call('explain', { errors })).explanations;
  assert.equal(dup.first, null);
  assert.doesNotMatch(dup.text, /The first block/);
  assert.equal(Object.hasOwn(other, 'first'), false);
});
