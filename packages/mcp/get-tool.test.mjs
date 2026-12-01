import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Getting started' },
    { id: 'note', type: 'callout', slots: { body: [{ id: 'inside', type: 'paragraph', text: 'Bring fuel.' }] } },
    { type: 'heading', level: 2, text: 'On a Mac' },
  ],
};

const refused = (key, pattern, d = doc) =>
  assert.rejects(callTool({}, 'get', { doc: d, key }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, pattern);
    return true;
  });

test('get is listed after section, local, read-only and idempotent, and takes doc and key', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'section') + 1]?.name, 'get');
  const tool = TOOLS.find((t) => t.name === 'get');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'key']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'key']);
});

test('a JSON pointer gives the nested block there and its path', async () => {
  const reply = await callTool({}, 'get', { doc, key: '/blocks/1/slots/body/0' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { block: doc.blocks[1].slots.body[0], path: '/blocks/1/slots/body/0' });
});

test('an id gives that block, nested ones too, and a bare blocks array works', async () => {
  assert.deepEqual((await callTool({}, 'get', { doc, key: 'intro' })).structuredContent, { block: doc.blocks[0], path: '/blocks/0' });
  assert.deepEqual((await callTool({}, 'get', { doc: doc.blocks, key: 'inside' })).structuredContent.path, '/blocks/1/slots/body/0');
});

test('a heading anchor gives the heading when no id equals it', async () => {
  for (const key of ['on-a-mac', '#on-a-mac']) {
    assert.deepEqual((await callTool({}, 'get', { doc, key })).structuredContent, { block: doc.blocks[2], path: '/blocks/2' });
  }
});

test('a key that names nothing is InvalidParams naming the closest id or path', async () => {
  await refused('intr', /no block with id or anchor "intr"\. Did you mean "intro"\?/);
  await refused('/blocks/7', /no block at "\/blocks\/7"\. Did you mean "\/blocks\/0"\?/);
  await refused('zzzzzzzz', /no block with id or anchor "zzzzzzzz"$/);
});

test('a doc that is not a doc, an empty key or a missing key is InvalidParams', async () => {
  await refused('intro', /doc/, 'x');
  await refused('', /key must be/);
  await assert.rejects(callTool({}, 'get', { doc }), (e) => e.code === ErrorCode.InvalidParams && /get needs key/.test(e.message));
});
