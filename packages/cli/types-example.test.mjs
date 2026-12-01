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

test('types <type> --example prints a block that validate passes, or exits 1 saying it cannot, for every listed type', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const names = [...list.blocks.map((b) => b.type), ...list.aliases.map((a) => a.type)];
  assert.ok(names.length > 0);
  for (const name of names) {
    const r = await call(['types', name, '--example']);
    if (r.status === 1) {
      assert.equal(r.stdout, '', name);
      assert.match(r.stderr, /no example for/, name);
      continue;
    }
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    const block = JSON.parse(r.stdout);
    const alias = list.aliases.find((a) => a.type === name);
    assert.equal(block.type, alias ? alias.aliasOf : name);
    assert.deepEqual(validate({ blocks: [block] }), { ok: true }, name);
  }
});

test('paragraph, heading, image and callout print a block', async () => {
  for (const name of ['paragraph', 'heading', 'image', 'callout']) {
    const r = await call(['types', name, '--example']);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(JSON.parse(r.stdout).type, name);
  }
});

test('types h2 --example prints a heading with level 2', async () => {
  const r = await call(['types', 'h2', '--example']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { type: 'heading', level: 2 });
});

test('--example needs a type, and --json without it is unchanged', async () => {
  const none = await call(['types', '--example']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--example takes a type/);
  const unknown = await call(['types', 'nope', '--example']);
  assert.equal(unknown.status, 2);
  const json = JSON.parse((await call(['types', 'callout', '--json'])).stdout);
  assert.equal(json.type, 'callout');
  assert.ok(Array.isArray(json.fields));
});
