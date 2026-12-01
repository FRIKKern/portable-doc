import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { stats } from '../cli/commands/stats.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon, see ' }, { type: 'text', value: 'the table', marks: [{ type: 'link', attrs: { href: 'https://example.com/tides' } }] }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Moorings' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Boats tie up on the east wall.' }] },
  ],
};

// What portable-doc stats --json prints for one doc, less its file name.
const cli = (d) => JSON.parse(JSON.stringify(stats(d)));

test('stats is listed, local, read-only and idempotent, and takes doc alone', () => {
  const tool = TOOLS.find((t) => t.name === 'stats');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('stats tool counts a two-heading doc as the CLI does', async () => {
  const reply = await callTool({}, 'stats', { doc });
  assert.equal(reply.isError, undefined);
  const text = JSON.parse(reply.content[0].text);
  assert.deepEqual(text, cli(doc));
  assert.deepEqual(JSON.parse(JSON.stringify(reply.structuredContent)), text);
  assert.equal(text.headings, 2);
  assert.equal(text.links, 1);
  assert.deepEqual(text.types, { heading: 2, paragraph: 2 });
  assert.deepEqual((await callTool({}, 'stats', { doc: doc.blocks })).structuredContent, reply.structuredContent);
});

test('a doc that is not a doc is InvalidParams naming it, as for diff', async () => {
  for (const d of [5, null, 'x', {}, { blocks: 1 }]) {
    await assert.rejects(callTool({}, 'stats', { doc: d }), (e) => e.code === ErrorCode.InvalidParams && /doc must be/.test(e.message));
  }
  await assert.rejects(callTool({}, 'stats', {}), (e) => e.code === ErrorCode.InvalidParams && /stats needs doc/.test(e.message));
});
