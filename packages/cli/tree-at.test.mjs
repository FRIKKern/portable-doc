import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = JSON.stringify({
  blocks: [
    { type: 'heading', level: 2, text: 'Harbour notes' },
    { type: 'section', blocks: [{ type: 'callout', slots: { body: [{ type: 'paragraph', text: 'The tide turns at noon.' }] } }] },
    { type: 'paragraph', text: 'Moor at the east quay.' },
  ],
});
const para = '/blocks/1/blocks/0/slots/body/0';

test('tree --at prints the ancestors of a block, then the block, each at its depth', async () => {
  const r = await call(['tree', '--at', para], doc);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  assert.equal(lines.pop(), '');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^section {2}\/blocks\/1 {2}/);
  assert.match(lines[1], /^ {2}callout {2}\/blocks\/1\/blocks\/0 {2}/);
  assert.equal(lines[2], `    paragraph  ${para}  The tide turns at noon.`);
});

test('tree --at --json marks the ancestors', async () => {
  const r = await call(['tree', '--at', para, '--json'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map(({ type, path, depth, ancestor }) => ({ type, path, depth, ancestor })), [
    { type: 'section', path: '/blocks/1', depth: 1, ancestor: true },
    { type: 'callout', path: '/blocks/1/blocks/0', depth: 2, ancestor: true },
    { type: 'paragraph', path: para, depth: 3, ancestor: false },
  ]);
});

test('tree --at a block prints what it holds; --depth 1 shows the block alone', async () => {
  const all = await call(['tree', '--at', '/blocks/1', '--json'], doc);
  assert.deepEqual(JSON.parse(all.stdout).map((r) => r.path), ['/blocks/1', '/blocks/1/blocks/0', para]);
  const one = await call(['tree', '--at', '/blocks/1/blocks/0', '--depth', '1', '--json'], doc);
  assert.equal(one.status, 0, one.stderr);
  assert.deepEqual(JSON.parse(one.stdout).map((r) => [r.path, r.ancestor]), [['/blocks/1', true], ['/blocks/1/blocks/0', false]]);
});

test('tree --at a path with no block exits 2 naming the nearest block path', async () => {
  const top = await call(['tree', '--at', '/blocks/9'], doc);
  assert.equal(top.status, 2);
  assert.equal(top.stdout, '');
  assert.equal(top.stderr, '<stdin>: no block at /blocks/9; the nearest is /blocks\n');
  const deep = await call(['tree', '--at', '/blocks/1/blocks/0/slots/body/4'], doc);
  assert.equal(deep.status, 2);
  assert.match(deep.stderr, /the nearest is \/blocks\/1\/blocks\/0\n$/);
});
