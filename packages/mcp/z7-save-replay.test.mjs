// Z7: replay the synthetic paste/undo/redo flush from @portable-doc/editor
// 0.1.0-alpha.1, e0cd971aeb922103dd6c594a8a1dc40b67942b98,
// packages/editor/test-inputs/paper-editor/paste-redo-ops.json. Keep the old
// payload here so a later editor sync cannot silently update the sender.
// This checks today's MCP apply_ops boundary, not browser history, durable
// storage, a rolling deployment or compatibility of every editor operation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const oldBatch = [{
  op: 'patch-block',
  id: 'paragraph-1',
  patch: {
    content: [
      { type: 'text', value: 'Start ' },
      { type: 'strong', children: [{ type: 'text', value: 'Bold' }] },
      { type: 'text', value: ' and ' },
      { type: 'em', children: [{ type: 'text', value: 'italic' }] },
    ],
  },
}];

test('Z7 apply_ops accepts an alpha.1 editor save and preserves newer host data', { timeout: 5000 }, async () => {
  const doc = {
    title: 'Journal',
    blocks: [
      { id: 'before', type: 'heading', level: 2, text: 'Notes' },
      { id: 'paragraph-1', type: 'paragraph', qa: { keep: 'host' }, content: [{ type: 'text', value: 'Start ' }] },
      { id: 'after', type: 'paragraph', text: 'Leave this alone.' },
    ],
  };
  // An independent snapshot also catches an in-place change to a neighbour.
  const expected = structuredClone(doc);
  expected.blocks[1].content = [
    { type: 'text', value: 'Start ' },
    { type: 'strong', children: [{ type: 'text', value: 'Bold' }] },
    { type: 'text', value: ' and ' },
    { type: 'em', children: [{ type: 'text', value: 'italic' }] },
  ];
  assert.equal(oldBatch.length, 1);
  assert.notDeepEqual(doc, expected);
  const reply = await callTool({}, 'apply_ops', { doc, ops: oldBatch });
  assert.equal(reply.isError, undefined);
  const saved = { ok: true, doc: expected, check: { ok: true } };
  assert.deepEqual(reply.structuredContent, saved, 'structured save');
  assert.deepEqual(JSON.parse(reply.content[0].text), saved, 'text save');
});
