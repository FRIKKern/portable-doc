import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { asDoc, diffDocs } from '../cli/diff-core.js';
import { TOOLS, callTool } from './tools.js';

const DOC = { blocks: [{ id: 'h', type: 'heading', level: 2, text: 'Title' }, { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }] };
const content = [{ type: 'text', value: 'New body.' }];
const ops = [{ op: 'patch-block', id: 'p', patch: { content } }];

test('apply_ops takes an optional boolean diff', () => {
  const schema = TOOLS.find((t) => t.name === 'apply_ops').inputSchema;
  assert.equal(schema.properties.diff.type, 'boolean');
  assert.equal(schema.properties.diff.default, false);
  assert.deepEqual(schema.required, ['doc', 'ops']);
});

test('patch-block with diff true lists one changed block', async () => {
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops, diff: true });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.equal(out.ok, true);
  assert.deepEqual(out.check, { ok: true });
  assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 0, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [['changed', 'paragraph', 'p', 1, 1]]);
  // The same changes the diff tool gives between the doc sent and the doc returned.
  const { summary, changes } = diffDocs(asDoc(DOC), asDoc(out.doc));
  assert.deepEqual({ summary: out.summary, changes: out.changes }, { summary, changes });
  assert.deepEqual(out.changes, (await callTool({}, 'diff', { a: DOC, b: out.doc })).structuredContent.changes);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'apply_ops', { doc: DOC.blocks, ops, diff: true })).structuredContent.changes, out.changes);
});

test('without diff the reply has no changes key', async () => {
  for (const args of [{ doc: DOC, ops }, { doc: DOC, ops, diff: false }]) {
    const reply = await callTool({}, 'apply_ops', args);
    assert.equal(Object.hasOwn(reply.structuredContent, 'changes'), false);
    assert.equal(Object.hasOwn(reply.structuredContent, 'summary'), false);
    const doc = { blocks: [DOC.blocks[0], { id: 'p', type: 'paragraph', content }] };
    assert.deepEqual(reply.structuredContent, { ok: true, doc, check: validate(doc) });
    assert.equal(reply.content[0].text, JSON.stringify({ ok: true, doc, check: { ok: true } }, null, 2));
  }
});

test('a refused batch gives no changes, and a diff that is not a boolean is InvalidParams', async () => {
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops: [{ op: 'patch-block', id: 'nope', patch: { level: 9 } }], diff: true });
  assert.equal(reply.isError, true);
  assert.equal(reply.structuredContent.ok, false);
  assert.equal(Object.hasOwn(reply.structuredContent, 'changes'), false);
  await assert.rejects(callTool({}, 'apply_ops', { doc: DOC, ops, diff: 'yes' }), (e) => e.code === ErrorCode.InvalidParams && /diff must be true or false/.test(e.message));
});
