import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS, callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const [A, B, C] = [[text('Alpha')], [text('Bravo')], [text('Charlie')]];
const DOC = {
  blocks: [
    { id: 'l', type: 'list', ordered: true, items: [A, B, C] },
    { id: 'p', type: 'paragraph', content: [text('Not a list.')] },
  ],
};

const apply = (ops) => callTool({}, 'apply_ops', { doc: DOC, ops });
const list = async (op) => {
  const reply = await apply([op]);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent.check, { ok: true });
  assert.deepEqual(reply.structuredContent.doc.blocks[1], DOC.blocks[1]);
  return reply.structuredContent.doc.blocks[0];
};
const refusal = async (op, error) => {
  const reply = await apply([op]);
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, { ok: false, index: 0, error });
};

test('remove-item 1 on a three-item list leaves items 0 and 2, every other field kept', async () => {
  assert.deepEqual(await list({ op: 'remove-item', id: 'l', item: 1 }), { ...DOC.blocks[0], items: [A, C] });
  assert.equal(DOC.blocks[0].items.length, 3, 'the doc sent is not changed');
});

test('move-item puts the item at index to, the others kept in order', async () => {
  assert.deepEqual((await list({ op: 'move-item', id: 'l', item: 0, to: 2 })).items, [B, C, A]);
  assert.deepEqual((await list({ op: 'move-item', id: 'l', item: 2, to: 0 })).items, [C, A, B]);
  assert.deepEqual((await list({ op: 'move-item', id: 'l', item: 1, to: 1 })).items, [A, B, C]);
});

test('remove-item and move-item are refused as add-item is', async () => {
  const past = (field, n) => `${field} ${n} is past the 3 items of list l; ${field} counts from 0, so 0 to 2`;
  for (const [op, reason] of [
    [{ op: 'remove-item', id: 'l', item: 5 }, past('item', 5)],
    [{ op: 'remove-item', id: 'l', item: -1 }, 'item must be a whole number from 0 to 2'],
    [{ op: 'move-item', id: 'l', item: 0, to: 3 }, past('to', 3)],
    [{ op: 'move-item', id: 'l', item: 3, to: 0 }, past('item', 3)],
    [{ op: 'move-item', id: 'l', item: 0 }, 'move-item takes id, item and to; missing to'],
  ]) {
    await refusal(op, { code: 'invalid_op', op, reason });
  }
  await refusal({ op: 'remove-item', id: 'p', item: 0 }, { code: 'type_mismatch', target: 'p', op: 'remove-item' });
  await refusal({ op: 'move-item', id: 'p', item: 0, to: 0 }, { code: 'type_mismatch', target: 'p', op: 'move-item' });
  await refusal({ op: 'remove-item', id: 'nope', item: 0 }, { code: 'block_not_found', target: 'nope', op: 'remove-item' });
});

test('the apply_ops description names remove-item and move-item', () => {
  const { description } = TOOLS.find((t) => t.name === 'apply_ops');
  for (const op of ['remove-item', 'move-item']) assert.ok(description.includes(`${op} {`), op);
});
