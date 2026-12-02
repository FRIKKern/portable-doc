import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const heading = (level, value, id) => ({ ...(id === undefined ? {} : { id }), type: 'heading', level, content: [{ type: 'text', value }] });
const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });

const before = () => ({
  title: 'Guide',
  blocks: [heading(2, 'Install'), para('intro', 'Read this first.'), heading(2, 'Set up', 'setup'), heading(2, 'Notes'), heading(3, 'Notes'), { type: 'paragraph', content: [{ type: 'text', value: 'No id.' }] }],
});
const after = () => ({
  title: 'Guide',
  blocks: [heading(2, 'Installation'), heading(2, 'Set up', 'setup'), heading(2, 'Notes'), heading(3, 'Notes'), { type: 'paragraph', content: [{ type: 'text', value: 'No id.' }] }],
});

const call = async (args) => (await callTool({}, 'anchors', args)).structuredContent;

test('anchors is local, read-only and idempotent, and takes doc and an optional before', () => {
  const tool = TOOLS.find((t) => t.name === 'anchors');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'before']);
});

test('a doc lists its heading anchors and block ids in document order, repeats suffixed, blocks without ids left out', async () => {
  assert.deepEqual(await call({ doc: before() }), {
    anchors: [
      { anchor: 'install', kind: 'heading', text: 'Install', path: '/blocks/0' },
      { anchor: 'intro', kind: 'id', text: 'Read this first.', path: '/blocks/1' },
      { anchor: 'setup', kind: 'heading', text: 'Set up', path: '/blocks/2' },
      { anchor: 'notes', kind: 'heading', text: 'Notes', path: '/blocks/3' },
      { anchor: 'notes-2', kind: 'heading', text: 'Notes', path: '/blocks/4' },
    ],
  });
  assert.deepEqual(await call({ doc: before().blocks.slice(5) }), { anchors: [] });
});

test('with before, Install renamed to Installation and the removed id intro are named, install with closest installation', async () => {
  const out = await call({ doc: after(), before: before() });
  assert.deepEqual(out.anchors.map((a) => a.anchor), ['installation', 'setup', 'notes', 'notes-2']);
  assert.deepEqual(out.removed, [
    { anchor: 'install', was: 'Install', closest: 'installation' },
    { anchor: 'intro', was: 'Read this first.', closest: null },
  ]);
});

test('a renamed heading that also moved is still matched by spelling', async () => {
  const moved = { blocks: [heading(2, 'Set up', 'setup'), heading(2, 'Installation')] };
  assert.deepEqual((await call({ doc: moved, before: before() })).removed.find((r) => r.anchor === 'install'), { anchor: 'install', was: 'Install', closest: 'installation' });
});

test('the same docs give removed: []', async () => {
  assert.deepEqual((await call({ doc: after(), before: after() })).removed, []);
  assert.deepEqual((await call({ doc: before(), before: before() })).removed, []);
});

test('a before that is not a doc is InvalidParams naming before', async () => {
  await assert.rejects(call({ doc: after(), before: 'nope' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /^before must be/);
    return true;
  });
});
