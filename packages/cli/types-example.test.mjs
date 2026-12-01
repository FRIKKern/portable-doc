import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('types <type> --example prints a block validate passes, or exits 1 saying so, for every type and alias types lists', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const names = [...list.blocks, ...list.aliases].map((t) => t.type);
  assert.ok(names.length > 10);
  for (const name of names) {
    const r = await call(['types', name, '--example']);
    if (r.status === 1) {
      assert.equal(r.stdout, '', name);
      assert.match(r.stderr, /^portable-doc types: no example for /, name);
      continue;
    }
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    const block = JSON.parse(r.stdout);
    assert.deepEqual(validate({ blocks: [block] }), { ok: true }, name);
  }
});

test('paragraph, heading, image and callout each print a block of their own type', async () => {
  for (const type of ['paragraph', 'heading', 'image', 'callout']) {
    const r = await call(['types', type, '--example']);
    assert.equal(r.status, 0, `${type}: ${r.stderr}`);
    assert.equal(JSON.parse(r.stdout).type, type);
  }
});

test('an alias prints the type it stands for, with the value its spelling sets', async () => {
  const r = await call(['types', 'h2', '--example']);
  assert.equal(r.status, 0, r.stderr);
  const block = JSON.parse(r.stdout);
  assert.equal(block.type, 'heading');
  assert.equal(block.level, 2);
});

test('--example needs a type, and an unknown type still exits 2 with the closest name', async () => {
  const bare = await call(['types', '--example']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--example needs a type/);
  const unknown = await call(['types', 'calout', '--example']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Did you mean callout\?/);
});
