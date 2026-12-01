import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { asDoc, diffDocs } from '../cli/diff-core.js';
import { TOOLS, callTool } from './tools.js';

const before = { blocks: [{ id: 'p1', type: 'paragraph', text: 'The quick brown fox.' }] };
const after = { blocks: [{ id: 'p1', type: 'paragraph', text: 'The quick red fox.' }, { id: 'c1', type: 'callout', tone: 'info', text: 'New.' }] };

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('diff is listed right after render, local, read-only and idempotent, and takes a and b', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'render') + 1]?.name, 'diff');
  const tool = TOOLS.find((t) => t.name === 'diff');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['a', 'b']);
});

test('diff tool reports a changed paragraph and an added block', async () => {
  const reply = await callTool({}, 'diff', { a: before, b: after });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.equal(out.same, false);
  assert.deepEqual(out.summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [['changed', 'paragraph', 'p1', 0, 0], ['added', 'callout', 'c1', null, 1]]);
  assert.deepEqual(out.changes[0].fields, [{ path: 'text', words: [{ op: '=', text: 'The quick ' }, { op: '-', text: 'brown' }, { op: '+', text: 'red' }, { op: '=', text: ' fox.' }] }]);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The same changes as portable-doc diff --json.
  assert.deepEqual(out.changes, diffDocs(asDoc(before), asDoc(after)).changes);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'diff', { a: before.blocks, b: after.blocks })).structuredContent, out);
});

test('the same doc on both sides gives same: true and no changes', async () => {
  const out = (await callTool({}, 'diff', { a: after, b: structuredClone(after) })).structuredContent;
  assert.equal(out.same, true);
  assert.deepEqual(out.changes, []);
});

test('a side that is not a doc, or a missing side, is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'diff', { a: 'x', b: after }), invalid(/\ba must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'diff', { a: before, b: { title: 'no blocks' } }), invalid(/\bb must be an object with a blocks array, or a blocks array, got no blocks$/));
  await assert.rejects(callTool({}, 'diff', { a: before }), invalid(/diff needs b/));
  await assert.rejects(callTool({}, 'diff', { a: before, b: after, c: 1 }), invalid(/diff takes no argument "c"; it takes a, b/));
});
