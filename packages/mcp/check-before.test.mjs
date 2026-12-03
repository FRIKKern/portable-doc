// SPDX-License-Identifier: Apache-2.0
// MCP check's before: the doc as it was before an edit. Problems it already had, by check's fingerprint with
// each block taken back to where it was, are left out and counted in existing, as check --new-since does
// against a git ref, so ok reflects only what the edit added. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
const ONE = para('one', 'Moor the the boat.');
const TWO = para('two', 'Check the the tide.');
const THREE = para('three', 'Coil the the rope.');
const CALM = para('calm', 'Calm water.');
const QUIET = para('quiet', 'Quiet bay.');
// Two repeated-word problems, at /blocks/0 and /blocks/1.
const BEFORE = { title: 'Harbour', blocks: [ONE, TWO] };

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const rows = (reply) => reply.problems.map((p) => `${p.check} ${p.rule} ${p.path}`);

test('a doc with two problems as before and a third added gives only the third, existing 2 and ok false', async () => {
  const reply = await call({ doc: { ...BEFORE, blocks: [ONE, TWO, THREE] }, before: BEFORE });
  assert.equal(reply.ok, false);
  assert.deepEqual(rows(reply), ['lint repeated-word /blocks/2']);
  assert.equal(reply.counts.lint, 1);
  assert.equal(reply.existing, 2);
});

test('the same doc as before gives ok true, no problems and existing 2', async () => {
  const reply = await call({ doc: BEFORE, before: BEFORE });
  assert.equal(reply.ok, true);
  assert.deepEqual(reply.problems, []);
  assert.equal(reply.counts.lint, 0);
  assert.equal(reply.existing, 2);
});

test('moving a block, or adding one above it, does not make its problem new', async () => {
  const was = { title: 'Harbour', blocks: [ONE, CALM, QUIET] };
  const moved = await call({ doc: { ...was, blocks: [CALM, QUIET, ONE] }, before: was });
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.problems, []);
  assert.equal(moved.existing, 1);
  const pushed = await call({ doc: { ...BEFORE, blocks: [CALM, ONE, TWO] }, before: BEFORE });
  assert.equal(pushed.ok, true);
  assert.equal(pushed.existing, 2);
});

test('a block before lacks counts all its problems as new, and an edit that fixes one counts only the rest', async () => {
  const fresh = await call({ doc: { ...BEFORE, blocks: [THREE] }, before: { title: 'Harbour', blocks: [CALM] } });
  assert.deepEqual(rows(fresh), ['lint repeated-word /blocks/0']);
  assert.equal(fresh.existing, 0);
  const fixed = await call({ doc: { ...BEFORE, blocks: [para('one', 'Moor the boat.'), TWO] }, before: BEFORE });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.existing, 1);
});

test('without before the reply has no existing count', async () => {
  const reply = await call({ doc: BEFORE });
  assert.equal(reply.problems.length, 2);
  assert.equal(Object.hasOwn(reply, 'existing'), false);
});

test('a before that is not a doc is InvalidParams naming before', async () => {
  for (const before of ['doc.json', { title: 'Harbour' }, 3]) {
    await assert.rejects(call({ doc: BEFORE, before }), (e) => e.code === ErrorCode.InvalidParams && /before must be an object with a blocks array/.test(e.message), JSON.stringify(before));
  }
});
