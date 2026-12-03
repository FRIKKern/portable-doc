import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (id) => ({ id, type: 'paragraph', content: text(id) });
const head = (id, level) => ({ id, type: 'heading', level, content: text(id) });

const doc = {
  blocks: [
    head('guide', 1),
    para('lead'),
    head('install', 2),
    para('step'),
    { id: 'mac', type: 'h3', content: text('On a Mac') },
    para('brew'),
    head('use', 2),
    para('run'),
    { id: 'faq', type: 'h1', content: text('FAQ') },
    para('ask'),
  ],
};

const ids = (reply) => reply.structuredContent.blocks.map((b) => b.id);

test('section is listed, local, read-only and idempotent, and takes doc and id', () => {
  const tool = TOOLS.find((t) => t.name === 'section');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'id']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'id', 'format']);
});

test('an h2 section stops at the next h2', async () => {
  const reply = await callTool({}, 'section', { doc, id: 'install' });
  assert.equal(reply.isError, undefined);
  // The h3 alias inside counts as level 3, so it stays in the section.
  assert.deepEqual(ids(reply), ['install', 'step', 'mac', 'brew']);
  assert.equal(reply.structuredContent.from, 2);
  assert.equal(reply.structuredContent.to, 6);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('stops at an h1', async () => {
  const reply = await callTool({}, 'section', { doc, id: 'use' });
  assert.deepEqual(ids(reply), ['use', 'run']);
  assert.deepEqual([reply.structuredContent.from, reply.structuredContent.to], [6, 8]);
  // An h1 section runs past every h2 to the next h1, and the last one to the end of the doc.
  assert.deepEqual(ids(await callTool({}, 'section', { doc, id: 'guide' })), ['guide', 'lead', 'install', 'step', 'mac', 'brew', 'use', 'run']);
  const last = await callTool({}, 'section', { doc, id: 'faq' });
  assert.deepEqual([ids(last), last.structuredContent.from, last.structuredContent.to], [['faq', 'ask'], 8, 10]);
});

test('a JSON pointer names the heading too, and a blocks array works', async () => {
  const reply = await callTool({}, 'section', { doc: doc.blocks, id: '/blocks/4' });
  assert.deepEqual(ids(reply), ['mac', 'brew']);
  assert.deepEqual([reply.structuredContent.from, reply.structuredContent.to], [4, 6]);
});

test('a paragraph id is InvalidParams', async () => {
  const refused = (id, pattern) => assert.rejects(callTool({}, 'section', { doc, id }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
  await refused('lead', /"lead" is a block of type "paragraph", not a heading/);
  await refused('/blocks/1', /"\/blocks\/1" is a block of type "paragraph", not a heading/);
  await refused('nowhere', /no top-level block "nowhere"/);
  await refused('/blocks/10', /no top-level block "\/blocks\/10"/);
  await refused('/blocks/01', /no top-level block/);
  const nested = { blocks: [{ id: 'box', type: 'callout', content: text('x'), blocks: [head('inner', 2)] }] };
  await assert.rejects(callTool({}, 'section', { doc: nested, id: 'inner' }), (e) => e.code === ErrorCode.InvalidParams && /no top-level block "inner"/.test(e.message));
  await assert.rejects(callTool({}, 'section', { doc, id: '' }), (e) => e.code === ErrorCode.InvalidParams && /id must be/.test(e.message));
  await assert.rejects(callTool({}, 'section', { doc }), (e) => e.code === ErrorCode.InvalidParams && /section needs id/.test(e.message));
});
