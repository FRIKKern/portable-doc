import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { links } from '../cli/commands/links.js';
import { TOOLS, callTool } from './tools.js';

const tides = 'https://example.com/tides';
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide ', marks: [{ type: 'link', href: tides }] },
        { type: 'text', value: 'tables', marks: [{ type: 'bold' }, { type: 'link', href: tides }] },
        { type: 'text', value: '.' },
      ],
    },
    {
      type: 'card',
      tone: 'info',
      slots: {
        title: [{ type: 'heading', text: 'Board' }],
        action: [{ type: 'action', href: 'https://example.com/board', label: 'Open the board' }],
      },
    },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('links is listed after diff, local, read-only and idempotent, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'diff') + 1]?.name, 'links');
  const tool = TOOLS.find((t) => t.name === 'links');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('links tool returns href, words and pointer for a paragraph link and a card action', async () => {
  const reply = await callTool({}, 'links', { doc });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out, {
    links: [
      { href: tides, text: 'tide tables', path: '/blocks/1' },
      { href: 'https://example.com/board', text: 'Open the board', path: '/blocks/2/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The same list as portable-doc links --json.
  assert.deepEqual(out.links, links(doc.blocks));
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent, out);
});

test('an empty doc, or one without links, gives { links: [] }', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [doc.blocks[0]] })).structuredContent, { links: [] });
});

test('a doc that is not a doc, a missing doc or an extra argument is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'x' }), invalid(/\bdoc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'links', {}), invalid(/links needs doc/));
  await assert.rejects(callTool({}, 'links', { doc, format: 'json' }), invalid(/links takes no argument "format"; it takes doc/));
});
