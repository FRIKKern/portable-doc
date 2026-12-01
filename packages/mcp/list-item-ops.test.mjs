import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS, callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const DOC = {
  blocks: [
    { id: 'l', type: 'list', ordered: false, items: [[text('First')], [text('Second')]] },
    { id: 't', type: 'list', task: true, items: [{ content: [text('Pack')], checked: true }, [text('Sail')], 'Moor'] },
    { id: 'p', type: 'paragraph', content: [text('Not a list.')] },
  ],
};

const apply = (ops, doc = DOC) => callTool({}, 'apply_ops', { doc, ops });

const refusal = async (op, error) => {
  const reply = await apply([op]);
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, { ok: false, index: 0, error });
};

test('add-item appends a plain-text item to a list, and the edited doc checks', async () => {
  const reply = await apply([{ op: 'add-item', id: 'l', text: 'Third' }]);
  assert.equal(reply.isError, undefined);
  const { doc, check } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], { ...DOC.blocks[0], items: [[text('First')], [text('Second')], [text('Third')]] });
  assert.deepEqual(doc.blocks.slice(1), DOC.blocks.slice(1));
  assert.deepEqual(check, { ok: true });
  assert.equal(DOC.blocks[0].items.length, 2, 'the doc sent is not changed');
});

test('add-item with after puts the item after that index; on a task list it is unchecked', async () => {
  const after = (await apply([{ op: 'add-item', id: 'l', text: 'Between', after: 0 }])).structuredContent.doc.blocks[0];
  assert.deepEqual(after.items, [[text('First')], [text('Between')], [text('Second')]]);
  const task = (await apply([{ op: 'add-item', id: 't', text: 'Dock' }])).structuredContent.doc.blocks[1];
  assert.deepEqual(task.items.at(-1), { content: [text('Dock')], checked: false });
});

test('check-item 1 true on a task list ticks that item and keeps the others', async () => {
  const reply = await apply([{ op: 'check-item', id: 't', item: 1, checked: true }]);
  assert.equal(reply.isError, undefined);
  const { doc, check } = reply.structuredContent;
  assert.deepEqual(doc.blocks[1].items, [{ content: [text('Pack')], checked: true }, { content: [text('Sail')], checked: true }, 'Moor']);
  assert.deepEqual(check, { ok: true });
  const cleared = (await apply([{ op: 'check-item', id: 't', item: 0, checked: false }])).structuredContent.doc.blocks[1];
  assert.deepEqual(cleared.items[0], { content: [text('Pack')], checked: false });
});

test('add-item and check-item are refused as set-text refuses', async () => {
  await refusal({ op: 'add-item', id: 'p', text: 'x' }, { code: 'type_mismatch', target: 'p', op: 'add-item' });
  await refusal({ op: 'add-item', id: 'nope', text: 'x' }, { code: 'block_not_found', target: 'nope', op: 'add-item' });
  await refusal({ op: 'check-item', id: 'l', item: 0, checked: true }, { code: 'type_mismatch', target: 'l', op: 'check-item' });
  const past = { op: 'check-item', id: 't', item: 3, checked: true };
  await refusal(past, { code: 'invalid_op', op: past, reason: 'item 3 is past the 3 items of list t; item counts from 0, so 0 to 2' });
  const notString = { op: 'add-item', id: 'l', text: 3 };
  await refusal(notString, { code: 'invalid_op', op: notString, reason: 'text must be a string' });
});

test('the tool descriptions name the ops and what explain and find give', () => {
  const described = (name) => TOOLS.find((t) => t.name === name).description;
  for (const op of ['set-text', 'set-link', 'add-item', 'check-item']) assert.ok(described('apply_ops').includes(`${op} {`), op);
  assert.match(described('explain'), /under/);
  assert.match(described('find'), /accents fold/);
});
