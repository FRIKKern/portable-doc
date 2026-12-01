import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const para = (id, content) => ({ id, type: 'paragraph', content });
const DOC = { blocks: [para('p', [link('X', 'https://x.org'), { type: 'text', value: ' and ' }, link('Y', '/y')])] };
const BEFORE = structuredClone(DOC);

const apply = (op) => callTool({}, 'apply_ops', { doc: DOC, ops: [op] });

test('set-link refuses a to the renderer would write as #, naming the address, and leaves the doc as it was', async () => {
  for (const to of ['javascript:alert(1)', '//host.example/x', '']) {
    const op = { op: 'set-link', id: 'p', from: 'https://x.org', to };
    const reply = await apply(op);
    assert.equal(reply.isError, true, to);
    const { error } = reply.structuredContent;
    assert.equal(error.code, 'invalid_op');
    assert.deepEqual(error.op, op);
    assert.ok(error.reason.includes(JSON.stringify(to)), error.reason);
    assert.equal(error.addresses, undefined);
  }
  assert.deepEqual(DOC, BEFORE);
});

test('set-link with a from the block does not hold lists the addresses it does', async () => {
  const op = { op: 'set-link', id: 'p', from: 'http://x.org', to: 'https://y.org' };
  const reply = await apply(op);
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent.error, {
    code: 'invalid_op',
    op,
    reason: 'block "p" holds no address equal to from "http://x.org"',
    addresses: ['https://x.org', '/y'],
  });
});

test('set-link lists at most 20 addresses, each once', async () => {
  const many = Array.from({ length: 30 }, (_, i) => link(`L${i}`, `/l${i % 25}`));
  const reply = await callTool({}, 'apply_ops', { doc: { blocks: [para('m', many)] }, ops: [{ op: 'set-link', id: 'm', from: '/none', to: '/new' }] });
  assert.deepEqual(reply.structuredContent.error.addresses, Array.from({ length: 20 }, (_, i) => `/l${i}`));
});

test('a set-link with a field of the wrong shape names the field', async () => {
  const cases = [
    [{ op: 'set-link', id: '', from: '/y', to: '/z' }, /\bid\b/],
    [{ op: 'set-link', id: 'p', from: 3, to: '/z' }, /\bfrom\b/],
    [{ op: 'set-link', id: 'p', from: '/y', to: null }, /\bto\b/],
    [{ op: 'set-link', id: 'p', from: '/y', to: '/z', extra: 1 }, /exactly the fields/],
  ];
  for (const [op, reason] of cases) {
    const { error } = (await apply(op)).structuredContent;
    assert.equal(error.code, 'invalid_op');
    assert.match(error.reason, reason);
  }
});

test('a good set-link still applies', async () => {
  const reply = await apply({ op: 'set-link', id: 'p', from: 'https://x.org', to: 'https://x.org/new' });
  assert.equal(reply.isError, undefined);
  const { doc, check } = reply.structuredContent;
  assert.deepEqual(doc.blocks[0], para('p', [link('X', 'https://x.org/new'), { type: 'text', value: ' and ' }, link('Y', '/y')]));
  assert.deepEqual(check, { ok: true });
});
