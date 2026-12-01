import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const para = (id, content) => ({ id, type: 'paragraph', content });
const DOC = {
  blocks: [
    para('p', [link('Old one', '/old'), { type: 'text', value: ', ' }, link('kept', '/keep'), { type: 'text', value: ' and ' }, link('old two', '/old')]),
    { id: 'a', type: 'action', label: 'Go', href: '/old' },
    para('n', [{ type: 'text', value: 'No links here.' }]),
  ],
};

const apply = (ops) => callTool({}, 'apply_ops', { doc: DOC, ops });

const refusal = async (op, error) => {
  const reply = await apply([op]);
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent, { ok: false, index: 0, error });
};

test('set-link points both /old links in a paragraph at /new and keeps /keep', async () => {
  const reply = await apply([{ op: 'set-link', id: 'p', from: '/old', to: '/new' }]);
  assert.equal(reply.isError, undefined);
  const { doc, check } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], para('p', [link('Old one', '/new'), { type: 'text', value: ', ' }, link('kept', '/keep'), { type: 'text', value: ' and ' }, link('old two', '/new')]));
  assert.deepEqual(doc.blocks.slice(1), DOC.blocks.slice(1));
  assert.deepEqual(check, { ok: true });
  assert.equal(DOC.blocks[0].content[0].marks[0].href, '/old', 'the doc sent is not changed');
});

test("set-link rewrites an action block's href", async () => {
  const reply = await apply([{ op: 'set-link', id: 'a', from: '/old', to: '/new' }]);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent.doc.blocks[1], { id: 'a', type: 'action', label: 'Go', href: '/new' });
});

test('set-link refuses a block without the address, an unknown id, a repeated id and a to that is not a string', async () => {
  const noLink = { op: 'set-link', id: 'n', from: '/old', to: '/new' };
  await refusal(noLink, { code: 'invalid_op', op: noLink, reason: 'block "n" holds no address equal to from "/old"', addresses: [] });
  const keepOnly = { op: 'set-link', id: 'p', from: '/gone', to: '/new' };
  await refusal(keepOnly, { code: 'invalid_op', op: keepOnly, reason: 'block "p" holds no address equal to from "/gone"', addresses: ['/old', '/keep'] });
  await refusal({ op: 'set-link', id: 'nope', from: '/old', to: '/new' }, { code: 'block_not_found', target: 'nope', op: 'set-link' });
  const notString = { op: 'set-link', id: 'p', from: '/old', to: 7 };
  await refusal(notString, { code: 'invalid_op', op: notString, reason: 'to must be a string' });
  const twice = { blocks: [...DOC.blocks, { id: 'a', type: 'action', label: 'Again', href: '/old' }] };
  const reply = await callTool({}, 'apply_ops', { doc: twice, ops: [{ op: 'set-link', id: 'a', from: '/old', to: '/new' }] });
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent.error, { code: 'duplicate_id', target: 'a', op: 'set-link' });
});
