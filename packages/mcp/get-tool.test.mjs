import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id) => ({ id, type: 'paragraph', content: text(id) });
const inside = para('inside');

const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 1, content: text('Intro') },
    { id: 'tip', type: 'callout', tone: 'info', content: text('Tip'), slots: { body: [inside] } },
    { type: 'heading', level: 2, content: text('Install now') },
    para('step'),
  ],
};

const refused = async (args, pattern) => {
  await assert.rejects(callTool({}, 'get', args), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
};

test('get is listed, local, read-only and idempotent, and takes doc and key', () => {
  const tool = TOOLS.find((t) => t.name === 'get');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'key']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'key']);
});

test('a JSON pointer gives the nested block there and its path', async () => {
  const reply = await callTool({}, 'get', { doc, key: '/blocks/1/slots/body/0' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { block: inside, path: '/blocks/1/slots/body/0' });
});

test('an id gives that block, nested ones too, and a blocks array is a doc', async () => {
  assert.deepEqual((await callTool({}, 'get', { doc, key: 'step' })).structuredContent, { block: doc.blocks[3], path: '/blocks/3' });
  assert.deepEqual((await callTool({}, 'get', { doc: doc.blocks, key: 'inside' })).structuredContent, { block: inside, path: '/blocks/1/slots/body/0' });
});

test('a heading anchor gives the heading that has no id', async () => {
  for (const key of ['install-now', '#install-now']) {
    assert.deepEqual((await callTool({}, 'get', { doc, key })).structuredContent, { block: doc.blocks[2], path: '/blocks/2' });
  }
});

test('a key that names nothing is InvalidParams with the closest id or path', async () => {
  await refused({ doc, key: 'intr' }, /no block with id or anchor "intr"; Did you mean "intro"\?/);
  await refused({ doc, key: '/blocks/1/slots/body/1' }, /no block at "\/blocks\/1\/slots\/body\/1"; Did you mean "\/blocks\/1\/slots\/body\/0"\?/);
  await refused({ doc, key: 'nothing-like-it' }, /no block with id or anchor "nothing-like-it"$/);
});

test('a doc that is not a doc, or a key that is not a string, is InvalidParams', async () => {
  await refused({ doc: 'x', key: 'intro' }, /doc must be an object with a blocks array/);
  await refused({ doc, key: 3 }, /key must be a JSON pointer/);
  await refused({ doc }, /get needs key/);
});
