import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { asDoc, diffDocs } from '../cli/diff-core.js';
import { TOOLS, callTool } from './tools.js';

const para = (id, value) => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });
const A = { blocks: [para('p1', 'The quick brown fox jumps.'), para('p2', 'A second line.')] };
const B = { blocks: [para('p1', 'The slow brown fox jumps.'), para('p2', 'A second line.'), { type: 'heading', id: 'h1', level: 2, content: [{ type: 'text', value: 'New' }] }] };

test('diff is listed, local, read-only and idempotent, and takes a and b', () => {
  const tool = TOOLS.find((t) => t.name === 'diff');
  assert.ok(tool);
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'render') + 1], tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['a', 'b']);
});

test('diff tool reports a changed paragraph and an added block', async () => {
  const reply = await callTool({}, 'diff', { a: A, b: B });
  assert.equal(reply.isError, undefined);
  const { same, summary, changes } = reply.structuredContent;
  assert.equal(same, false);
  assert.deepEqual(summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
  assert.deepEqual(changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [
    ['changed', 'paragraph', 'p1', 0, 0],
    ['added', 'heading', 'h1', null, 2],
  ]);
  const [field] = changes[0].fields;
  assert.equal(field.path, 'content');
  assert.ok(field.words.some((w) => w.op === '-' && w.text === 'quick'));
  assert.ok(field.words.some((w) => w.op === '+' && w.text === 'slow'));
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The same changes as portable-doc diff --json.
  assert.deepEqual(changes, diffDocs(asDoc(A), asDoc(B)).changes);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'diff', { a: A.blocks, b: B })).structuredContent, reply.structuredContent);
});

test('the same docs give same: true and no changes', async () => {
  const { structuredContent } = await callTool({}, 'diff', { a: A, b: structuredClone(A) });
  assert.equal(structuredContent.same, true);
  assert.deepEqual(structuredContent.changes, []);
});

test('a side that is not a doc, or missing, is InvalidParams naming it', async () => {
  for (const [args, name] of [[{ a: 'x', b: B }, 'a'], [{ a: A, b: { blocks: 5 } }, 'b'], [{ a: A, b: null }, 'b'], [{ a: A }, 'b']]) {
    await assert.rejects(callTool({}, 'diff', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(args));
      assert.match(e.message, new RegExp(`\\b${name}\\b`));
      return true;
    });
  }
  await assert.rejects(callTool({}, 'diff', { a: A, b: B, doc: A }), (e) => e.code === ErrorCode.InvalidParams && /takes no argument "doc"/.test(e.message));
});
