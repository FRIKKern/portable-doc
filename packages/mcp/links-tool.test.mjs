import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { links } from '../cli/commands/links.js';
import { TOOLS, callTool } from './tools.js';

const tides = 'https://example.com/tides';
const doc = {
  blocks: [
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
      tone: 'info',
      slots: {
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Card body text.' }] }],
        action: [{ type: 'action', href: 'https://example.com/board', label: 'Open the board' }],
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
      { href: tides, text: 'tide tables', path: '/blocks/0' },
      { href: 'https://example.com/board', text: 'Open the board', path: '/blocks/1/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The same list portable-doc links --json prints.
  assert.deepEqual(reply.structuredContent.links, links(doc.blocks));
});

test('a blocks array works too; an empty doc gives no links', async () => {
  assert.equal((await callTool({}, 'links', { doc: doc.blocks })).structuredContent.links.length, 2);
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [] })).structuredContent, { links: [] });
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'nope' }), (e) => e.code === ErrorCode.InvalidParams && /doc must be an object with a blocks array/.test(e.message));
  await assert.rejects(callTool({}, 'links', {}), (e) => e.code === ErrorCode.InvalidParams && /links needs doc/.test(e.message));
});
