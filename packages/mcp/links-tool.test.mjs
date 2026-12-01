import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'See the ' }, { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: 'https://example.com/tides' }] }, { type: 'text', value: '.' }] },
    {
      type: 'card',
      slots: {
        title: [{ type: 'heading', text: 'Board' }],
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'No links here.' }] }],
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
      { href: 'https://example.com/tides', text: 'tide tables', path: '/blocks/0' },
      { href: 'https://example.com/board', text: 'Open the board', path: '/blocks/1/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // A blocks array gives the same pointers, from the doc root.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent, reply.structuredContent);
});

test('the pointer names the block to patch: one apply_ops edit fixes the address', async () => {
  const card = { ...doc.blocks[1], id: 'card' };
  const { links } = (await callTool({}, 'links', { doc: [card] })).structuredContent;
  assert.equal(links[0].path, '/blocks/0/slots/action/0');
  const action = { ...card.slots.action[0], href: 'https://example.com/board-2' };
  const fixed = await callTool({}, 'apply_ops', { doc: [card], ops: [{ op: 'patch-block', id: 'card', patch: { slots: { ...card.slots, action: [action] } } }] });
  assert.equal(fixed.structuredContent.ok, true);
  const after = (await callTool({}, 'links', { doc: fixed.structuredContent.doc })).structuredContent.links;
  assert.deepEqual(after, [{ href: 'https://example.com/board-2', text: 'Open the board', path: '/blocks/0/slots/action/0' }]);
});

test('an empty doc gives no links', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [] })).structuredContent, { links: [] });
});

test('a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'nope' }), (e) => e.code === ErrorCode.InvalidParams && /doc must be an object with a blocks array/.test(e.message));
  await assert.rejects(callTool({}, 'links', {}), (e) => e.code === ErrorCode.InvalidParams && /links needs doc/.test(e.message));
});
