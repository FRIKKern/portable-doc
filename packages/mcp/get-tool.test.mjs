import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const fuel = { type: 'paragraph', content: text('The dock opens at six.') };
const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Harbour guide' },
    { id: 'note', type: 'callout', tone: 'info', content: text('Note'), slots: { body: [fuel, { id: 'tide', type: 'paragraph', content: text('Mind the tide.') }] } },
    { type: 'heading', level: 2, text: 'Moorings' },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('get is listed after section, local, read-only and idempotent, and takes doc and key or keys', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'section') + 1]?.name, 'get');
  const tool = TOOLS.find((t) => t.name === 'get');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'key', 'keys', 'format']);
});

test('a JSON pointer gives the nested block there and its path', async () => {
  const reply = await callTool({}, 'get', { doc, key: '/blocks/1/slots/body/0' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { block: fuel, path: '/blocks/1/slots/body/0' });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a block id gives that block, nested ones too, and a blocks array is a doc', async () => {
  assert.deepEqual((await callTool({}, 'get', { doc, key: 'intro' })).structuredContent, { block: doc.blocks[0], path: '/blocks/0' });
  assert.deepEqual((await callTool({}, 'get', { doc: doc.blocks, key: 'tide' })).structuredContent.path, '/blocks/1/slots/body/1');
});

test('a heading anchor gives the heading, with or without #', async () => {
  for (const key of ['moorings', '#moorings']) assert.deepEqual((await callTool({}, 'get', { doc, key })).structuredContent, { block: doc.blocks[2], path: '/blocks/2' });
});

test('a key that names nothing is InvalidParams naming the closest id, path or anchor', async () => {
  await assert.rejects(callTool({}, 'get', { doc, key: 'intr' }), invalid(/no block with id "intr"; Did you mean "intro"\?/));
  await assert.rejects(callTool({}, 'get', { doc, key: '/blocks/1/slots/body/3' }), invalid(/no block at "\/blocks\/1\/slots\/body\/3"; Did you mean "\/blocks\/1\/slots\/body\/0"\?/));
  await assert.rejects(callTool({}, 'get', { doc, key: '#mooring' }), invalid(/no heading with anchor "#mooring"; Did you mean "#moorings"\?/));
  await assert.rejects(callTool({}, 'get', { doc, key: 'harbourmaster' }), invalid(/: no block with id "harbourmaster"$/));
});

test('a doc that is not a doc, or a key that is not a string, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'get', { doc: 'x', key: 'intro' }), invalid(/doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'get', { doc, key: 3 }), invalid(/key must be/));
  await assert.rejects(callTool({}, 'get', { doc }), invalid(/get needs key/));
});

test('keys gives each block in key order, as portable-doc get with several keys', async () => {
  const reply = await callTool({}, 'get', { doc, keys: ['tide', '#moorings', '/blocks/0'] });
  assert.deepEqual(reply.structuredContent, {
    blocks: [
      { block: doc.blocks[1].slots.body[1], path: '/blocks/1/slots/body/1' },
      { block: doc.blocks[2], path: '/blocks/2' },
      { block: doc.blocks[0], path: '/blocks/0' },
    ],
  });
  await assert.rejects(callTool({}, 'get', { doc, keys: ['intro', 'tid'] }), invalid(/no block with id "tid"; Did you mean "tide"\?/));
  await assert.rejects(callTool({}, 'get', { doc, key: 'intro', keys: ['tide'] }), invalid(/give key or keys, not both/));
  for (const keys of [[], 'intro', ['intro', ''], [3]]) await assert.rejects(callTool({}, 'get', { doc, keys }), invalid(/keys must be a list of keys/));
});
