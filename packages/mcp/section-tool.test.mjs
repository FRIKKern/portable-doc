import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const head = (level, value, id) => ({ id, type: 'heading', level, content: [{ type: 'text', value }] });

const doc = {
  blocks: [
    head(1, 'Harbour guide', 'guide'),
    head(2, 'Moorings', 'moorings'),
    para('Buoys are free.', 'buoys'),
    { id: 'fees', type: 'h3', content: [{ type: 'text', value: 'Fees' }] },
    para('Ten a night.'),
    head(2, 'Fuel', 'fuel'),
    para('The dock opens at six.'),
    { id: 'town', type: 'h1', content: [{ type: 'text', value: 'Town' }] },
    para('Shops close at five.'),
  ],
};

test('section is listed, local, read-only and idempotent, and takes doc and id', () => {
  const tool = TOOLS.find((t) => t.name === 'section');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'id']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'id']);
});

test('an h2 section stops at the next h2', async () => {
  const reply = await callTool({}, 'section', { doc, id: 'moorings' });
  assert.equal(reply.isError, undefined);
  // The h3 under it is part of the section; the next h2 is not.
  assert.deepEqual(reply.structuredContent, { blocks: doc.blocks.slice(1, 5), from: 1, to: 4 });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('stops at an h1', async () => {
  // An h1 alias counts as level 1, so it ends the h2 before it.
  assert.deepEqual((await callTool({}, 'section', { doc, id: 'fuel' })).structuredContent, { blocks: doc.blocks.slice(5, 7), from: 5, to: 6 });
  // An h3 alias stops at the next h2; the last h1 runs to the end of the doc.
  assert.deepEqual((await callTool({}, 'section', { doc, id: 'fees' })).structuredContent, { blocks: doc.blocks.slice(3, 5), from: 3, to: 4 });
  assert.deepEqual((await callTool({}, 'section', { doc, id: 'town' })).structuredContent, { blocks: doc.blocks.slice(7), from: 7, to: 8 });
});

test('a JSON pointer names the heading too, in a blocks array as well', async () => {
  assert.deepEqual((await callTool({}, 'section', { doc: doc.blocks, id: '/blocks/0' })).structuredContent, { blocks: doc.blocks.slice(0, 7), from: 0, to: 6 });
});

test('a paragraph id is InvalidParams', async () => {
  const refused = (id) => (e) => e.code === ErrorCode.InvalidParams && e.message.includes(`id ${JSON.stringify(id)} names no top-level heading`);
  for (const id of ['buoys', '/blocks/2', '/blocks/99', '/blocks/01', 'nowhere']) await assert.rejects(callTool({}, 'section', { doc, id }), refused(id));
  // A heading nested inside a list is not a top-level heading.
  const nested = { blocks: [{ type: 'list', items: [{ content: [{ type: 'text', value: 'Item' }], children: [head(2, 'Inner', 'inner')] }] }] };
  await assert.rejects(callTool({}, 'section', { doc: nested, id: 'inner' }), refused('inner'));
  await assert.rejects(callTool({}, 'section', { doc, id: 5 }), (e) => e.code === ErrorCode.InvalidParams && /id must be a string/.test(e.message));
  await assert.rejects(callTool({}, 'section', { doc }), (e) => e.code === ErrorCode.InvalidParams && /section needs id/.test(e.message));
});
