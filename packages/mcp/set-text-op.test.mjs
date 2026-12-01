import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const DOC = {
  blocks: [
    { id: 'h', type: 'heading', level: 2, content: [text('Old '), { type: 'text', value: 'title', marks: [{ type: 'strong' }] }] },
    { id: 'p', type: 'paragraph', content: [text('Kept as it was.')] },
    { id: 't', type: 'table', rows: [[[text('Ada')], [text('36')]]] },
  ],
};

const apply = (ops, doc = DOC) => callTool({}, 'apply_ops', { doc, ops });

const refusal = async (op, error, doc) => {
  const reply = await apply([op], doc);
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, { ok: false, index: 0, error });
};

test('set-text gives a heading one plain text node and keeps its id and level', async () => {
  const reply = await apply([{ op: 'set-text', id: 'h', text: 'New title' }]);
  assert.equal(reply.isError, undefined);
  const { doc, check } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], { id: 'h', type: 'heading', level: 2, content: [text('New title')] });
  assert.deepEqual(doc.blocks.slice(1), DOC.blocks.slice(1));
  assert.deepEqual(check, { ok: true });
  assert.equal(DOC.blocks[0].content[0].value, 'Old ', 'the doc sent is not changed');
});

test('set-text rewords a blockquote, not only its quote alias, and keeps its attribution', async () => {
  const quote = { id: 'q', type: 'blockquote', attribution: 'Ada', content: [text('Old words.')] };
  const reply = await apply([{ op: 'set-text', id: 'q', text: 'New words.' }], { blocks: [quote] });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent.doc.blocks[0], { ...quote, content: [text('New words.')] });
});

test('set-text refuses a table, an unknown id, a repeated id and a text that is not a string', async () => {
  await refusal({ op: 'set-text', id: 't', text: 'x' }, { code: 'type_mismatch', target: 't', op: 'set-text' });
  await refusal({ op: 'set-text', id: 'nope', text: 'x' }, { code: 'block_not_found', target: 'nope', op: 'set-text' });
  const notString = { op: 'set-text', id: 'h', text: 3 };
  await refusal(notString, { code: 'invalid_op', op: notString });
  const twice = { blocks: [...DOC.blocks, { id: 'p', type: 'paragraph', content: [text('Again.')] }] };
  await refusal({ op: 'set-text', id: 'p', text: 'x' }, { code: 'duplicate_id', target: 'p', op: 'set-text' }, twice);
});
