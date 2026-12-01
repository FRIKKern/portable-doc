import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('upgrade is listed after import_markdown, local, read-only and idempotent, and takes doc alone', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'import_markdown') + 1]?.name, 'upgrade');
  const tool = TOOLS.find((t) => t.name === 'upgrade');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('upgrade tool moves a heading text to its current name', async () => {
  const doc = { title: 'Notes', blocks: [{ type: 'heading', level: 1, text: 'Plan' }, { type: 'paragraph', content: [{ type: 'text', value: 'kept' }] }] };
  const reply = await callTool({}, 'upgrade', { doc });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    doc: { title: 'Notes', blocks: [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'Plan' }] }, doc.blocks[1]] },
    changes: [{ path: '/blocks/0', from: ['text'], to: ['content'] }],
    dropped: [],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  assert.equal(doc.blocks[0].text, 'Plan', 'the doc given is not changed');
});

test('a doc with nothing old comes back unchanged with no changes; a blocks array stays an array', async () => {
  const blocks = [{ type: 'code', value: 'x' }];
  assert.deepEqual((await callTool({}, 'upgrade', { doc: blocks })).structuredContent, { doc: blocks, changes: [], dropped: [] });
});

test('a value that loses to the current name is dropped and listed with its path', async () => {
  const out = (await callTool({}, 'upgrade', { doc: [{ type: 'code', code: 'old', value: 'new' }] })).structuredContent;
  assert.deepEqual(out, { doc: [{ type: 'code', value: 'new' }], changes: [{ path: '/0', from: ['code'], to: [] }], dropped: [{ path: '/0/code', name: 'code', field: 'value' }] });
});

test('a doc that is not a doc, or a missing or extra argument, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'upgrade', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'upgrade', { doc: { title: 'no blocks' } }), invalid(/got no blocks$/));
  await assert.rejects(callTool({}, 'upgrade', {}), invalid(/upgrade needs doc/));
  await assert.rejects(callTool({}, 'upgrade', { doc: [], a: 1 }), invalid(/upgrade takes no argument "a"; it takes doc/));
});
