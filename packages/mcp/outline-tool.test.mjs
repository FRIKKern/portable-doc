import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { outline } from '../cli/commands/outline.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { id: 'guide', type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Read the tide tables first.' }] },
    {
      type: 'callout',
      tone: 'info',
      content: [{ type: 'text', value: 'Note' }],
      slots: { body: [{ type: 'heading', level: 3, text: 'Fuel' }, { type: 'paragraph', content: [{ type: 'text', value: 'The dock opens at six.' }] }] },
    },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('outline is listed after blocks, local, read-only and idempotent, and takes doc or docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'blocks') + 1]?.name, 'outline');
  const tool = TOOLS.find((t) => t.name === 'outline');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, []);
  assert.ok(Object.hasOwn(tool.inputSchema.properties, 'docs'));
});

test('outline tool lists nested headings with paths', async () => {
  const reply = await callTool({}, 'outline', { doc });
  assert.equal(reply.isError, undefined);
  const want = [
    { level: 1, text: 'Harbour guide', path: '/blocks/0', id: 'guide' },
    { level: 3, text: 'Fuel', path: '/blocks/2/slots/body/0', id: null },
  ];
  assert.deepEqual(reply.structuredContent, { headings: want });
  // The same list portable-doc outline --json prints, and a bare blocks array gives it too.
  assert.deepEqual(outline(doc.blocks), want);
  assert.deepEqual((await callTool({}, 'outline', { doc: doc.blocks })).structuredContent, { headings: want });
  await assert.rejects(callTool({}, 'outline', { doc: 'a doc' }), invalid(/doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'outline', { doc: { title: 'x' } }), invalid(/got no blocks/));
});

test('a doc without headings gives headings: []', async () => {
  const reply = await callTool({}, 'outline', { doc: { blocks: [doc.blocks[1]] } });
  assert.deepEqual(reply.structuredContent, { headings: [] });
});

test("anchors adds each heading's page anchor, as portable-doc outline --anchors --json", async () => {
  const guide = { blocks: [{ id: 'guide', type: 'heading', level: 1, text: 'Harbour guide' }, { type: 'heading', level: 2, text: 'Install' }, { type: 'heading', level: 2, text: 'Install' }] };
  const { headings } = (await callTool({}, 'outline', { doc: guide, anchors: true })).structuredContent;
  assert.deepEqual(headings.map((h) => [h.text, h.anchor]), [['Harbour guide', 'guide'], ['Install', 'install'], ['Install', 'install-2']]);
  assert.equal(headings[1].path, '/blocks/1');
  assert.deepEqual((await callTool({}, 'get', { doc: guide, key: `#${headings[1].anchor}` })).structuredContent.path, '/blocks/1');
  assert.equal((await callTool({}, 'outline', { doc: guide })).structuredContent.headings[1].anchor, undefined);
  await assert.rejects(callTool({}, 'outline', { doc: guide, anchors: 'yes' }), invalid(/anchors must be true or false/));
});
