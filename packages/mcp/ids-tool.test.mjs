import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const DOC = {
  title: 'Notes',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'list', ordered: false, items: [[{ type: 'text', value: 'One' }]] },
    { id: 'p', type: 'paragraph', text: 'Hello' },
  ],
};

test('ids is listed after apply_ops, local, read-only and idempotent, and takes a doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'apply_ops') + 1]?.name, 'ids');
  const tool = TOOLS.find((t) => t.name === 'ids');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('a heading gets setup, a list list-1, id p is kept, and the doc sent is unchanged', async () => {
  const sent = structuredClone(DOC);
  const reply = await callTool({}, 'ids', { doc: sent });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { doc, added } = reply.structuredContent;
  assert.deepEqual(doc.blocks.map((b) => b.id), ['setup', 'list-1', 'p']);
  assert.deepEqual(added, [
    { path: '/blocks/0', id: 'setup' },
    { path: '/blocks/1', id: 'list-1' },
  ]);
  assert.equal(doc.title, 'Notes');
  assert.deepEqual(sent, DOC);
});

test('apply_ops can then patch the heading by the id ids gave it', async () => {
  const { doc } = (await callTool({}, 'ids', { doc: DOC })).structuredContent;
  const applied = await callTool({}, 'apply_ops', { doc, ops: [{ op: 'patch-block', id: 'setup', patch: { text: 'Set up' } }] });
  assert.equal(applied.isError, undefined);
  assert.equal(applied.structuredContent.ok, true);
  assert.equal(applied.structuredContent.doc.blocks[0].text, 'Set up');
});

test('a doc whose blocks all have ids gives added: []', async () => {
  const doc = [{ id: 'a', type: 'paragraph', text: 'a' }];
  assert.deepEqual((await callTool({}, 'ids', { doc })).structuredContent, { doc, added: [] });
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'ids', { doc: 'x' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, /doc must be an object with a blocks array/);
    return true;
  });
});
