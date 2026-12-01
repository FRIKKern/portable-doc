import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const DOC = {
  blocks: [
    { id: 'top', type: 'h1', text: 'Guide' },
    { id: 'intro', type: 'paragraph', text: 'Start here.' },
    { id: 'a', type: 'heading', level: 2, text: 'Install' },
    { id: 'a1', type: 'paragraph', text: 'Run it.' },
    { id: 'a-sub', type: 'h3', text: 'On a Mac' },
    { id: 'a2', type: 'paragraph', text: 'Use the app.' },
    { id: 'b', type: 'h2', text: 'Use' },
    { id: 'b1', type: 'paragraph', text: 'Open a doc.' },
    { id: 'next', type: 'heading', level: 1, text: 'Reference' },
    { id: 'c1', type: 'paragraph', text: 'Every flag.' },
  ],
};
const ids = (out) => out.blocks.map((b) => b.id);

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('section is listed, local, read-only and idempotent, and takes doc and id', () => {
  const tool = TOOLS.find((t) => t.name === 'section');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'id']);
});

test('an h2 section stops at the next h2', async () => {
  const reply = await callTool({}, 'section', { doc: DOC, id: 'a' });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  // The h3 inside it does not end it; the h2 alias does.
  assert.deepEqual(ids(out), ['a', 'a1', 'a-sub', 'a2']);
  assert.deepEqual([out.from, out.to], [2, 5]);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
});

test('stops at an h1', async () => {
  const out = (await callTool({}, 'section', { doc: DOC, id: 'b' })).structuredContent;
  assert.deepEqual(ids(out), ['b', 'b1']);
  assert.deepEqual([out.from, out.to], [6, 7]);
  // An h1 runs to the next h1, and the last section to the end of the doc.
  assert.deepEqual(ids((await callTool({}, 'section', { doc: DOC, id: 'top' })).structuredContent), ['top', 'intro', 'a', 'a1', 'a-sub', 'a2', 'b', 'b1']);
  assert.deepEqual((await callTool({}, 'section', { doc: DOC, id: 'next' })).structuredContent, { blocks: DOC.blocks.slice(8), from: 8, to: 9 });
});

test('a JSON pointer names the same heading, and a blocks array is a doc too', async () => {
  const byId = (await callTool({}, 'section', { doc: DOC, id: 'a-sub' })).structuredContent;
  assert.deepEqual(ids(byId), ['a-sub', 'a2']);
  assert.deepEqual((await callTool({}, 'section', { doc: DOC.blocks, id: '/blocks/4' })).structuredContent, byId);
});

test('a paragraph id is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 'a1' }), invalid(/\bid "a1" is block 3, type "paragraph", not a heading$/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: '/blocks/1' }), invalid(/\bid "\/blocks\/1" is block 1, type "paragraph", not a heading$/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 'nope' }), invalid(/\bid "nope" names no top-level block/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: '/blocks/10' }), invalid(/\bid "\/blocks\/10" names no top-level block/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 3 }), invalid(/\bid must be/));
  await assert.rejects(callTool({}, 'section', { doc: 'x', id: 'a' }), invalid(/doc must be an object with a blocks array/));
});
