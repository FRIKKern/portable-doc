import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (value, id) => ({ id, type: 'paragraph', content: text(value) });
// The same doc with every id set again, the callout body's too: what ids or a second import gives.
const doc = (ids, plan = 'A plan.') => ({
  blocks: [
    { id: ids[0], type: 'heading', level: 2, content: text('Setup') },
    para(plan, ids[1]),
    { id: ids[2], type: 'callout', tone: 'info', content: text('Tip'), slots: { body: [para('Ports print a tide table too.', ids[3])] } },
  ],
});
const a = doc(['setup', 'paragraph-1', 'callout-1', 'paragraph-2']);
const b = doc(['h-1', 'p-1', 'c-1', 'p-2']);

test('two docs equal but for every id, a callout body too, are the same with ignore_ids and not without', async () => {
  const out = (await callTool({}, 'diff', { a, b, ignore_ids: true })).structuredContent;
  assert.deepEqual(out, { same: true, summary: { added: 0, removed: 0, moved: 0, changed: 0, doc: false }, changes: [] });
  const plain = (await callTool({}, 'diff', { a, b })).structuredContent;
  assert.equal(plain.same, false);
  assert.deepEqual(plain, (await callTool({}, 'diff', { a, b, ignore_ids: false })).structuredContent);
});

test('with one paragraph edited too, ignore_ids gives one changed entry naming its id from b', async () => {
  const edited = doc(['h-1', 'p-1', 'c-1', 'p-2'], 'A better plan.');
  const out = (await callTool({}, 'diff', { a, b: edited, ignore_ids: true })).structuredContent;
  assert.equal(out.same, false);
  assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 0, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [['changed', 'paragraph', 'p-1', 1, 1]]);
  // A removed block is named by its id in a.
  const cut = { blocks: b.blocks.slice(0, 1) };
  const gone = (await callTool({}, 'diff', { a, b: cut, ignore_ids: true })).structuredContent;
  assert.deepEqual(gone.changes.map((c) => [c.kind, c.id]), [['removed', 'paragraph-1'], ['removed', 'callout-1']]);
});

test('an ignore_ids that is not true or false is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'diff', { a, b, ignore_ids: 'yes' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /ignore_ids must be true or false/);
    return true;
  });
});
