import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { links } from '../cli/commands/links.js';
import { TOOLS, callTool } from './tools.js';

const board = 'https://example.com/board';
const tides = 'https://example.com/tides';
const doc = {
  blocks: [
    {
      id: 'p1',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: tides }] },
        { type: 'text', value: '.' },
      ],
    },
    {
      id: 'c1',
      type: 'card',
      tone: 'info',
      slots: {
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Card body text.' }] }],
        action: [{ type: 'action', href: board, label: 'Open the board' }],
      },
    },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('links is listed, local, read-only and idempotent, and takes doc alone', () => {
  const tool = TOOLS.find((t) => t.name === 'links');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('links tool returns href, words and pointer for a paragraph link and a card action', async () => {
  const reply = await callTool({}, 'links', { doc });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out, {
    links: [
      { href: tides, text: 'tide tables', path: '/blocks/0' },
      { href: board, text: 'Open the board', path: '/blocks/1/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The same list as portable-doc links --json.
  assert.deepEqual(out.links, links(doc.blocks));
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent, out);
});

test('an empty doc, or one without links, gives an empty list', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [{ type: 'paragraph', text: 'No address here.' }] })).structuredContent, { links: [] });
});

test('a doc that is not a doc, a missing doc or another argument is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'links', {}), invalid(/links needs doc/));
  await assert.rejects(callTool({}, 'links', { doc, a: 1 }), invalid(/links takes no argument "a"; it takes doc/));
});
