import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

test('upgrade is listed, local, read-only and idempotent, and takes doc alone', () => {
  const tool = TOOLS.find((t) => t.name === 'upgrade');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('upgrade tool moves a heading text to its current name', async () => {
  const old = { blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'paragraph', content: [{ type: 'text', value: 'The tide turns.' }] }] };
  const reply = await callTool({}, 'upgrade', { doc: old });
  assert.equal(reply.isError, undefined);
  const { doc, changes, dropped } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] });
  assert.deepEqual(doc.blocks[1], old.blocks[1]);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(changes, [{ path: '/blocks/0', from: ['text'], to: ['content'] }]);
  assert.deepEqual(dropped, []);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a doc with nothing old comes back unchanged with changes [], and a losing value is listed with its path', async () => {
  const current = [{ type: 'code', value: 'x' }];
  assert.deepEqual((await callTool({}, 'upgrade', { doc: current })).structuredContent, { doc: current, changes: [], dropped: [] });
  const both = await callTool({}, 'upgrade', { doc: [{ type: 'code', code: 'old', value: 'new' }] });
  assert.deepEqual(both.structuredContent, {
    doc: [{ type: 'code', value: 'new' }],
    changes: [{ path: '/0', from: ['code'], to: [] }],
    dropped: [{ path: '/0/code', name: 'code', field: 'value' }],
  });
});

test('a doc without a blocks array, or extra arguments, is InvalidParams', async () => {
  for (const doc of [5, 'x', { title: 'no blocks' }]) {
    await assert.rejects(callTool({}, 'upgrade', { doc }), (e) => e.code === ErrorCode.InvalidParams && /doc must be an object with a blocks array/.test(e.message));
  }
  await assert.rejects(callTool({}, 'upgrade', { doc: [], format: 'x' }), (e) => e.code === ErrorCode.InvalidParams && /takes no argument "format"/.test(e.message));
});
