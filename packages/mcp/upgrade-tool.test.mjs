import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const old = {
  blocks: [
    { type: 'heading', level: 2, text: 'Harbour notes' },
    { type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon.' }] },
  ],
};

test('upgrade is listed, local, read-only and idempotent, and takes doc alone', () => {
  const tool = TOOLS.find((t) => t.name === 'upgrade');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('upgrade tool moves a heading text to its current name', async () => {
  const reply = await callTool({}, 'upgrade', { doc: old });
  assert.equal(reply.isError, undefined);
  const { doc, changes, dropped } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] });
  assert.deepEqual(doc.blocks[1], old.blocks[1]);
  assert.deepEqual(changes, [{ path: '/blocks/0', from: ['text'], to: ['content'] }]);
  assert.deepEqual(dropped, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a doc with nothing old gives changes: [] and the doc unchanged, as a blocks array too', async () => {
  const current = { blocks: [old.blocks[1]] };
  assert.deepEqual((await callTool({}, 'upgrade', { doc: current })).structuredContent, { doc: current, changes: [], dropped: [] });
  assert.deepEqual((await callTool({}, 'upgrade', { doc: current.blocks })).structuredContent, { doc: current.blocks, changes: [], dropped: [] });
});

test('a value that loses to the current name is listed in dropped with its path', async () => {
  const both = { blocks: [{ type: 'code', code: 'old', value: 'new' }] };
  const reply = await callTool({}, 'upgrade', { doc: both });
  assert.deepEqual(reply.structuredContent, {
    doc: { blocks: [{ type: 'code', value: 'new' }] },
    changes: [{ path: '/blocks/0', from: ['code'], to: [] }],
    dropped: [{ path: '/blocks/0/code', name: 'code', field: 'value' }],
  });
});

test('a doc that is not a doc is InvalidParams naming it', async () => {
  for (const doc of [5, null, 'x', {}, { blocks: 1 }]) {
    await assert.rejects(callTool({}, 'upgrade', { doc }), (e) => e.code === ErrorCode.InvalidParams && /doc must be/.test(e.message));
  }
  await assert.rejects(callTool({}, 'upgrade', {}), (e) => e.code === ErrorCode.InvalidParams && /upgrade needs doc/.test(e.message));
});
