import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const tides = 'https://example.com/tides';
const board = 'https://example.com/board';
const doc = {
  blocks: [
    { id: 'lead', type: 'heading', level: 1, content: [{ type: 'text', value: 'Harbour' }] },
    {
      id: 'tide',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide ', marks: [{ type: 'link', href: tides }] },
        { type: 'text', value: 'tables', marks: [{ type: 'bold' }, { type: 'link', href: tides }] },
        { type: 'text', value: '.' },
      ],
    },
    {
      id: 'news',
      type: 'card',
      slots: {
        title: [{ type: 'heading', text: 'Notices' }],
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Berths open.' }] }],
        action: [{ type: 'action', href: board, label: 'Open the board' }],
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
      { href: board, text: 'Open the board', path: '/blocks/2/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a blocks array is read like a doc, and a doc without links gives an empty list', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent.links.map((l) => l.path), ['/blocks/1', '/blocks/2/slots/action/0']);
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [doc.blocks[0]] })).structuredContent, { links: [] });
});

test('a doc that is not a doc, or an extra argument, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'nope' }), (e) => e.code === ErrorCode.InvalidParams && /doc must be an object with a blocks array/.test(e.message));
  await assert.rejects(callTool({}, 'links', { doc, text: 'x' }), (e) => e.code === ErrorCode.InvalidParams && /takes no argument "text"/.test(e.message));
});
