import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const heading = (level, value, id) => ({ ...(id ? { id } : {}), type: 'heading', level, content: [{ type: 'text', value }] });

const before = () => ({
  title: 'Guide',
  blocks: [
    heading(1, 'Guide'),
    { id: 'intro', type: 'paragraph', text: 'Start here.' },
    heading(2, 'Install'),
    { type: 'section', blocks: [heading(3, 'Setup', 'setup-step')] },
    { id: 'p1', type: 'paragraph', text: 'Run it.' },
  ],
});

// Install renamed to Installation and the intro paragraph gone.
const after = () => ({
  title: 'Guide',
  blocks: [heading(1, 'Guide'), heading(2, 'Installation'), { type: 'section', blocks: [heading(3, 'Setup', 'setup-step')] }, { id: 'p1', type: 'paragraph', text: 'Run it.' }],
});

const call = async (args) => {
  const reply = await callTool({}, 'anchors', args);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

test('anchors is listed, local and read-only, and takes doc and an optional before', () => {
  const tool = TOOLS.find((t) => t.name === 'anchors');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'before']);
});

test('a doc lists its heading anchors, nested ones too, and its block ids, each with its path', async () => {
  const { anchors, removed } = await call({ doc: before() });
  assert.equal(removed, undefined);
  assert.deepEqual(anchors, [
    { anchor: 'guide', kind: 'heading', text: 'Guide', path: '/blocks/0' },
    { anchor: 'install', kind: 'heading', text: 'Install', path: '/blocks/2' },
    { anchor: 'setup-step', kind: 'heading', text: 'Setup', path: '/blocks/3/blocks/0' },
    { anchor: 'intro', kind: 'id', text: null, path: '/blocks/1' },
    { anchor: 'p1', kind: 'id', text: null, path: '/blocks/4' },
  ]);
});

test('with before, a renamed heading is named with its likely new anchor, and a removed id is named too', async () => {
  const { anchors, removed } = await call({ doc: after(), before: before() });
  assert.ok(anchors.some((a) => a.anchor === 'installation'));
  assert.deepEqual(removed, [
    { anchor: 'install', was: 'Install', closest: 'installation' },
    { anchor: 'intro', was: null, closest: null },
  ]);
});

test('the same docs give removed: [], and a blocks array is a doc too', async () => {
  assert.deepEqual((await call({ doc: before(), before: before() })).removed, []);
  assert.deepEqual((await call({ doc: after().blocks, before: after().blocks })).removed, []);
});

test('a doc or before that is not a doc is InvalidParams naming it', async () => {
  for (const [args, name] of [[{ doc: 'nope' }, /\bdoc must be/], [{ doc: after(), before: { title: 'x' } }, /before must be/]]) {
    await assert.rejects(callTool({}, 'anchors', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams);
      assert.match(e.message, name);
      return true;
    });
  }
});
