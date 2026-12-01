import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

// The same doc twice, its ids filled again: every block's, the one in the callout's body too.
const doc = (ids, second = 'The quick brown fox jumps.') => ({
  title: 'Notes',
  blocks: [
    { id: ids[0], type: 'paragraph', text: 'Stays put.' },
    { id: ids[1], type: 'paragraph', text: second },
    { id: ids[2], type: 'callout', tone: 'info', slots: { body: [{ id: ids[3], type: 'paragraph', text: 'Inside.' }] } },
  ],
});
const old = doc(['a1', 'a2', 'a3', 'a4']);
const fresh = doc(['b1', 'b2', 'b3', 'b4']);
const diff = async (args) => (await callTool({}, 'diff', args)).structuredContent;

test('diff lists ignore_ids, a boolean that defaults to false', () => {
  const tool = TOOLS.find((t) => t.name === 'diff');
  assert.deepEqual([tool.inputSchema.properties.ignore_ids.type, tool.inputSchema.properties.ignore_ids.default], ['boolean', false]);
  assert.match(tool.description, /ignore_ids/);
});

test('docs equal but for every id give same: true with ignore_ids and not without', async () => {
  const plain = await diff({ a: old, b: fresh });
  assert.equal(plain.same, false);
  assert.ok(plain.changes.length > 0);
  assert.deepEqual(await diff({ a: old, b: fresh, ignore_ids: false }), plain);
  const ignored = await diff({ a: old, b: fresh, ignore_ids: true });
  assert.equal(ignored.same, true);
  assert.deepEqual(ignored.changes, []);
});

test('ignore_ids leaves out the id of a block in a callout body', async () => {
  const callout = (id) => [{ id: 'c', type: 'callout', tone: 'info', slots: { body: [{ id, type: 'paragraph', text: 'Inside.' }] } }];
  assert.equal((await diff({ a: callout('x1'), b: callout('y1') })).same, false);
  assert.equal((await diff({ a: callout('x1'), b: callout('y1'), ignore_ids: true })).same, true);
});

test('with one paragraph edited too, ignore_ids gives one changed entry naming its id from b', async () => {
  const out = await diff({ a: old, b: doc(['b1', 'b2', 'b3', 'b4'], 'The quick red fox jumps.'), ignore_ids: true });
  assert.equal(out.same, false);
  assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 0, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [['changed', 'paragraph', 'b2', 1, 1]]);
  assert.deepEqual(out.changes[0].fields, [{ path: 'text', words: [{ op: '=', text: 'The quick ' }, { op: '-', text: 'brown' }, { op: '+', text: 'red' }, { op: '=', text: ' fox jumps.' }] }]);
});

test('a removed block is named by its id in a', async () => {
  const out = await diff({ a: old, b: { title: 'Notes', blocks: [{ id: 'b1', type: 'paragraph', text: 'Stays put.' }, fresh.blocks[2]] }, ignore_ids: true });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.id, c.from, c.to]), [['removed', 'a2', 1, null]]);
});

test('an ignore_ids that is not true or false is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'diff', { a: old, b: fresh, ignore_ids: 'yes' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /ignore_ids must be true or false/);
    return true;
  });
});
