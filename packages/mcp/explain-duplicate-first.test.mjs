// A duplicate_block_id explanation names the first block with that id, so an agent can rename the right one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from './explain.js';
import { callTool } from './tools.js';

const p = (id) => ({ id, type: 'paragraph', text: `Block ${id}.` });
const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

test('a nested duplicate id points at the first block holding it, and says so in words', async () => {
  const doc = { blocks: [p('a'), p('b'), { type: 'section', blocks: [p('c'), p('a')] }] };
  const { errors, explanations } = await call('validate', { doc, explain: true });
  assert.deepEqual(errors.map((e) => [e.code, e.path]), [['duplicate_block_id', '/blocks/2/blocks/1/id']]);
  const [told] = explanations;
  assert.equal(told.first, '/blocks/0');
  assert.match(told.text, / The first block with this id is at block 1 \(paragraph, id "a"\)\.$/);
});

test('three blocks with one id give the first block for both later errors', async () => {
  const doc = { blocks: [p('a'), p('a'), p('a')] };
  const { explanations } = await call('validate', { doc, explain: true });
  assert.deepEqual(explanations.map((e) => [e.path, e.first]), [['/blocks/1/id', '/blocks/0'], ['/blocks/2/id', '/blocks/0']]);
  const bare = [p('a'), p('a')];
  assert.deepEqual((await call('validate', { doc: bare, explain: true })).explanations.map((e) => e.first), ['/0']);
});

test('with no doc, first is null and the text names no first block; other codes get no first', () => {
  const [told] = explain([{ code: 'duplicate_block_id', path: '/blocks/1/id', message: 'id "a" is already used at /blocks/0/id' }]);
  assert.equal(told.first, null);
  assert.doesNotMatch(told.text, /The first block/);
  const [other] = explain([{ code: 'unknown_block_type', path: '/blocks/0/type' }], { blocks: [{ type: 'bannr' }] });
  assert.equal(Object.hasOwn(other, 'first'), false);
});
