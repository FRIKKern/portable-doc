import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'list', items: [{ content: [{ type: 'text', value: 'Install' }] }] },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read on.' }] },
  ],
};

test('ids is listed after apply_ops, local, read-only and idempotent, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'apply_ops') + 1]?.name, 'ids');
  const tool = TOOLS.find((t) => t.name === 'ids');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('ids gives a heading its slug and a list list-1, keeps p, lists the two it added and leaves the doc sent alone', async () => {
  const sent = structuredClone(doc);
  const reply = await callTool({}, 'ids', { doc: sent });
  assert.equal(reply.isError, undefined);
  const { doc: out, added } = reply.structuredContent;
  assert.deepEqual(out.blocks.map((b) => b.id), ['setup', 'list-1', 'p']);
  assert.deepEqual(added, [
    { path: '/blocks/0', id: 'setup' },
    { path: '/blocks/1', id: 'list-1' },
  ]);
  assert.deepEqual(sent, doc);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);

  const patched = await callTool({}, 'apply_ops', { doc: out, ops: [{ op: 'patch-block', id: 'setup', patch: { text: 'Install' } }] });
  assert.equal(patched.isError, undefined);
  assert.equal(patched.structuredContent.ok, true);
  assert.equal(patched.structuredContent.doc.blocks[0].text, 'Install');
});

test('ids on a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'ids', { doc: 'x' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /doc must be an object with a blocks array/);
    return true;
  });
});
