import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

test('upgrade is listed right after import_markdown, local, read-only and idempotent, and takes doc alone', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'import_markdown') + 1]?.name, 'upgrade');
  const tool = TOOLS.find((t) => t.name === 'upgrade');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('upgrade tool moves a heading text to its current name', async () => {
  const old = { blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }] };
  const reply = await callTool({}, 'upgrade', { doc: old });
  assert.equal(reply.isError, undefined);
  const { doc, changes, dropped } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] });
  assert.deepEqual(changes, [{ path: '/blocks/0', from: ['text'], to: ['content'] }]);
  assert.deepEqual(dropped, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a doc with nothing old comes back as it was, with no changes', async () => {
  const doc = [{ type: 'code', value: 'echo moor' }];
  const reply = await callTool({}, 'upgrade', { doc });
  assert.deepEqual(reply.structuredContent, { doc, changes: [], dropped: [] });
});

test('a value that loses to the current name is listed as dropped, with its path', async () => {
  const reply = await callTool({}, 'upgrade', { doc: [{ type: 'code', code: 'old', value: 'new' }] });
  const { doc, changes, dropped } = reply.structuredContent;
  assert.deepEqual(doc, [{ type: 'code', value: 'new' }]);
  assert.deepEqual(changes, [{ path: '/0', from: ['code'], to: [] }]);
  assert.deepEqual(dropped, [{ path: '/0/code', name: 'code', field: 'value' }]);
});

test('a doc that is not a doc, or missing, is InvalidParams naming it', async () => {
  for (const args of [{ doc: 5 }, { doc: { title: 'x' } }, {}]) {
    await assert.rejects(callTool({}, 'upgrade', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(args));
      assert.match(e.message, /doc/);
      return true;
    });
  }
});
