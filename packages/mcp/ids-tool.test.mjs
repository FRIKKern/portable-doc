import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = () => ({
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Setup' }] },
    { type: 'list', ordered: false, items: [[{ type: 'text', value: 'Moor the boat' }]] },
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Fuel at the dock.' }] },
  ],
});

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('ids is listed after apply_ops, local, read-only and idempotent, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'apply_ops') + 1]?.name, 'ids');
  const tool = TOOLS.find((t) => t.name === 'ids');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('a heading gets setup, a list list-1, id p is kept, and added names the two', async () => {
  const sent = doc();
  const before = structuredClone(sent);
  const reply = await callTool({}, 'ids', { doc: sent });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { doc: out, added } = reply.structuredContent;
  assert.equal(out.title, 'Harbour guide');
  assert.deepEqual(out.blocks.map((b) => b.id), ['setup', 'list-1', 'p']);
  assert.deepEqual(added, [
    { path: '/blocks/0', id: 'setup' },
    { path: '/blocks/1', id: 'list-1' },
  ]);
  // The doc sent is left as it was.
  assert.deepEqual(sent, before);
});

test('an apply_ops patch-block naming setup then succeeds', async () => {
  const { doc: out } = (await callTool({}, 'ids', { doc: doc() })).structuredContent;
  const reply = await callTool({}, 'apply_ops', { doc: out, ops: [{ op: 'patch-block', id: 'setup', patch: { level: 3 } }] });
  assert.equal(reply.isError, undefined);
  assert.equal(reply.structuredContent.ok, true);
  assert.equal(reply.structuredContent.doc.blocks[0].level, 3);
});

test('a blocks array gives a blocks array, and a doc with every id gives added []', async () => {
  const { doc: out, added } = (await callTool({}, 'ids', { doc: doc().blocks })).structuredContent;
  assert.ok(Array.isArray(out));
  assert.equal(added.length, 2);
  assert.deepEqual((await callTool({}, 'ids', { doc: out })).structuredContent.added, []);
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'ids', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'ids', {}), invalid(/ids needs doc/));
});
