import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'setup', type: 'heading', level: 2, content: [{ type: 'text', value: 'Set up' }] },
    { id: 'note', type: 'callout', slots: { body: [{ id: 'intro', type: 'paragraph', text: 'Bring fuel.' }] } },
  ],
};

const refused = async (args, pattern) => {
  await assert.rejects(callTool({}, 'get', args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, pattern);
    return true;
  });
};

test('get is listed right after section, local, and takes doc and key', () => {
  const names = TOOLS.map((t) => t.name);
  assert.equal(names[names.indexOf('section') + 1], 'get');
  const tool = TOOLS.find((t) => t.name === 'get');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'key']);
});

test('a JSON pointer gives the nested block there and its path', async () => {
  const reply = await callTool({}, 'get', { doc, key: '/blocks/1/slots/body/0' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { block: doc.blocks[1].slots.body[0], path: '/blocks/1/slots/body/0' });
});

test('an id gives that block, nested or not, and a blocks array works as a doc', async () => {
  const nested = await callTool({}, 'get', { doc, key: 'intro' });
  assert.deepEqual(nested.structuredContent, { block: doc.blocks[1].slots.body[0], path: '/blocks/1/slots/body/0' });
  const top = await callTool({}, 'get', { doc: doc.blocks, key: 'note' });
  assert.deepEqual(top.structuredContent, { block: doc.blocks[1], path: '/blocks/1' });
});

test('a heading anchor gives the heading', async () => {
  const reply = await callTool({}, 'get', { doc, key: '#setup' });
  assert.deepEqual(reply.structuredContent, { block: doc.blocks[0], path: '/blocks/0' });
});

test('a key that names nothing is InvalidParams naming the closest id or path', async () => {
  await refused({ doc, key: 'intr' }, /^.*no block with id "intr"; Did you mean "intro"\?$/);
  await refused({ doc, key: '/blocks/1/slots/body/1' }, /no block at "\/blocks\/1\/slots\/body\/1"; Did you mean "\/blocks\/1\/slots\/body\/0"\?$/);
  await refused({ doc, key: 'nothing-like-it' }, /no block with id "nothing-like-it"$/);
});

test('a doc that is not a doc, or an empty key, is InvalidParams', async () => {
  await refused({ doc: 'x', key: 'intro' }, /doc must be an object with a blocks array/);
  await refused({ doc, key: '' }, /key must be/);
});
