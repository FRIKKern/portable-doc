import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const tides = 'https://example.com/tides';
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: tides }] },
        { type: 'text', value: '.' },
      ],
    },
    {
      type: 'card',
      slots: {
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Fuel at the dock.' }] }],
        action: [{ type: 'action', href: 'https://example.com/fuel', label: 'Fuel dock' }],
      },
    },
  ],
};

test('links is listed, local, read-only and idempotent, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'links');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('links tool returns href, words and pointer for a paragraph link and a card action', async () => {
  const reply = await callTool({}, 'links', { doc });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    links: [
      { href: tides, text: 'tide tables', path: '/blocks/1' },
      { href: 'https://example.com/fuel', text: 'Fuel dock', path: '/blocks/2/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // A blocks array gives the same pointers.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent, reply.structuredContent);
});

test('an empty doc and a doc without links give no links', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [doc.blocks[0]] })).structuredContent, { links: [] });
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'nope' }), (e) => e.code === ErrorCode.InvalidParams && /doc must be an object with a blocks array/.test(e.message));
  await assert.rejects(callTool({}, 'links', {}), (e) => e.code === ErrorCode.InvalidParams && /links needs doc/.test(e.message));
});
