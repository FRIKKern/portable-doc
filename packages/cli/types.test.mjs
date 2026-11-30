import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('types lists every block type with its tier, callout and heading among them, then the aliases', async () => {
  const r = await call(['types']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Block types:\n/);
  assert.match(r.stdout, /^ {2}callout +widget$/m);
  assert.match(r.stdout, /^ {2}heading +element$/m);
  assert.match(r.stdout, /^ {2}h2 +alias of heading with level 2$/m);
  const json = JSON.parse((await call(['types', '--json'])).stdout);
  assert.deepEqual(json.blocks.find((b) => b.type === 'callout'), { type: 'callout', tier: 'widget' });
  assert.ok(json.blocks.some((b) => b.type === 'heading'));
});

test('types callout lists its fields with their JSON types', async () => {
  const r = await call(['types', 'callout']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^callout: widget\n/);
  assert.match(r.stdout, /^ {2}title +string +optional$/m);
  assert.match(r.stdout, /^ {2}slots +\{ body: block\[\] \} +optional$/m);
});

test('types h2 names it an alias of heading with level 2', async () => {
  const r = await call(['types', 'h2']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^h2: element, an alias of heading with level 2\n/);
  const json = JSON.parse((await call(['types', 'h2', '--json'])).stdout);
  assert.equal(json.aliasOf, 'heading');
  assert.deepEqual(json.sets, { level: 2 });
  const level = JSON.parse((await call(['types', 'heading', '--json'])).stdout).fields.find((f) => f.name === 'level');
  assert.deepEqual([level.minimum, level.maximum, level.enum], [1, 6, ['1', '2', '3', '4', '5', '6']]);
});

test('types nope exits 2 and suggests the closest type', async () => {
  const r = await call(['types', 'nope']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'portable-doc types: unknown block type "nope"\nDid you mean note?\n');
  const two = await call(['types', 'callout', 'heading']);
  assert.equal(two.status, 2);
  assert.match(two.stderr, /types takes one type/);
});
