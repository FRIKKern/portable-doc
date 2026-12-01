import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { outline } from '../cli/commands/outline.js';
import { TOOLS, callTool } from './tools.js';

const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide', id: 'guide' },
    { type: 'callout', tone: 'info', slots: { body: [{ type: 'paragraph', text: 'Tides.' }, { type: 'h3', text: 'Moorings' }] } },
  ],
};

test('outline is listed, local, read-only and idempotent, and takes doc alone', () => {
  const tool = TOOLS.find((t) => t.name === 'outline');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('outline tool lists nested headings with paths', async () => {
  const reply = await callTool({}, 'outline', { doc: DOC });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    headings: [
      { level: 1, text: 'Harbour guide', path: '/blocks/0', id: 'guide' },
      { level: 3, text: 'Moorings', path: '/blocks/1/slots/body/1', id: null },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The same list as portable-doc outline --json, and a bare blocks array reads the same.
  assert.deepEqual(reply.structuredContent.headings, outline(DOC.blocks));
  assert.deepEqual((await callTool({}, 'outline', { doc: DOC.blocks })).structuredContent, reply.structuredContent);
  // A non-doc is InvalidParams.
  for (const doc of [5, 'x', null, {}, { blocks: 'x' }]) {
    await assert.rejects(callTool({}, 'outline', { doc }), (e) => e.code === ErrorCode.InvalidParams && /doc must be/.test(e.message), JSON.stringify(doc));
  }
  await assert.rejects(callTool({}, 'outline', {}), (e) => e.code === ErrorCode.InvalidParams && /outline needs doc/.test(e.message));
});

test('a doc without headings gives headings: []', async () => {
  const reply = await callTool({}, 'outline', { doc: { blocks: [{ type: 'paragraph', text: 'Calm.' }] } });
  assert.deepEqual(reply.structuredContent, { headings: [] });
});
