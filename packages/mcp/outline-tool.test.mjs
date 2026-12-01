import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { outline } from '../cli/commands/outline.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'guide', type: 'h1', text: 'Guide' },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', text: 'Read first.' }, { type: 'heading', level: 3, text: 'Before you start' }] } },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('outline is listed right after blocks, local, read-only and idempotent, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'blocks') + 1]?.name, 'outline');
  const tool = TOOLS.find((t) => t.name === 'outline');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('outline tool lists nested headings with paths', async () => {
  const reply = await callTool({}, 'outline', { doc });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    headings: [
      { level: 1, text: 'Guide', path: '/blocks/0', id: 'guide' },
      { level: 3, text: 'Before you start', path: '/blocks/1/slots/body/1', id: null },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The same list as portable-doc outline --json, and a blocks array is a doc too.
  assert.deepEqual(reply.structuredContent.headings, outline(doc.blocks));
  assert.deepEqual((await callTool({}, 'outline', { doc: doc.blocks })).structuredContent, reply.structuredContent);
  await assert.rejects(callTool({}, 'outline', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'outline', {}), invalid(/outline needs doc/));
});

test('a doc without headings gives an empty list', async () => {
  const reply = await callTool({}, 'outline', { doc: [{ type: 'paragraph', text: 'Only words.' }] });
  assert.deepEqual(reply.structuredContent, { headings: [] });
});
