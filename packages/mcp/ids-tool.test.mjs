import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });

const sample = () => ({
  title: 'Guide',
  blocks: [
    heading(2, 'Setup'),
    { type: 'list', ordered: false, items: ['one', 'two'] },
    { id: 'p', type: 'paragraph', text: 'Kept as it is.' },
  ],
});

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('ids is listed after apply_ops, local, read-only and idempotent, and takes a doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'apply_ops') + 1]?.name, 'ids');
  const tool = TOOLS.find((t) => t.name === 'ids');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('a heading Setup gets setup, a list list-1, id p is kept, and added lists the two new ids', async () => {
  const sent = sample();
  const before = structuredClone(sent);
  const reply = await callTool({}, 'ids', { doc: sent });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { doc, added } = reply.structuredContent;
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.blocks.map((b) => b.id), ['setup', 'list-1', 'p']);
  assert.deepEqual(added, [{ path: '/blocks/0', id: 'setup' }, { path: '/blocks/1', id: 'list-1' }]);
  // The doc sent is left as it was.
  assert.deepEqual(sent, before);
});

test('a blocks array gives a blocks array, and a second heading Setup gets setup-2', async () => {
  const blocks = [heading(2, 'Setup'), heading(3, 'Setup')];
  const { doc, added } = (await callTool({}, 'ids', { doc: blocks })).structuredContent;
  assert.ok(Array.isArray(doc));
  assert.deepEqual(added.map((a) => a.id), ['setup', 'setup-2']);
});

test('apply_ops cannot name the heading before ids, and can after', async () => {
  const op = { op: 'patch-block', id: 'setup', patch: { level: 3 } };
  const without = await callTool({}, 'apply_ops', { doc: sample(), ops: [op] });
  assert.equal(without.isError, true);
  assert.equal(without.structuredContent.error.code, 'block_not_found');
  const { doc } = (await callTool({}, 'ids', { doc: sample() })).structuredContent;
  const applied = await callTool({}, 'apply_ops', { doc, ops: [op] });
  assert.equal(applied.isError, undefined);
  assert.equal(applied.structuredContent.ok, true);
  assert.equal(applied.structuredContent.doc.blocks[0].level, 3);
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'ids', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'ids', {}), invalid(/ids needs doc/));
});
