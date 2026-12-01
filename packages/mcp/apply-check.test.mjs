import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

const DOC = { blocks: [{ id: 'h', type: 'heading', level: 2, text: 'Title' }, { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }] };

test('patch to level 9 returns check.ok false with value_not_allowed', async () => {
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops: [{ op: 'patch-block', id: 'h', patch: { level: 9 } }] });
  // The edit still stands, as Barkpark Patch makes it; only check says the doc no longer validates.
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.equal(out.ok, true);
  assert.equal(out.doc.blocks[0].level, 9);
  assert.equal(out.check.ok, false);
  assert.deepEqual(out.check.errors.map(({ code, path }) => ({ code, path })), [{ code: 'value_not_allowed', path: '/blocks/0/level' }]);
  assert.deepEqual(out.check, validate(out.doc));
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
});

test('a clean edit returns check.ok true', async () => {
  const content = [{ type: 'text', value: 'New body.' }];
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops: [{ op: 'patch-block', id: 'p', patch: { content } }] });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { ok: true, doc: { blocks: [DOC.blocks[0], { id: 'p', type: 'paragraph', content }] }, check: { ok: true } });
});

test('a refused batch keeps its reply, with no check', async () => {
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops: [{ op: 'patch-block', id: 'nope', patch: { level: 9 } }] });
  assert.equal(reply.isError, true);
  assert.deepEqual(Object.keys(reply.structuredContent), ['ok', 'index', 'error']);
  assert.equal(reply.structuredContent.error.code, 'block_not_found');
});
