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

test('types <type> --example prints a block that validates, or exits 1, for every type and alias types lists', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const names = [...list.blocks, ...list.aliases].map((b) => b.type);
  assert.ok(names.length > 0, 'types lists no types');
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

test('--example needs a type, an unknown type still exits 2, and --json alone is unchanged', async () => {
  assert.equal((await call(['types', '--example'])).status, 2);
  const unknown = await call(['types', 'calout', '--example']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Did you mean callout\?/);
  const json = JSON.parse((await call(['types', 'callout', '--json'])).stdout);
  assert.equal(json.type, 'callout');
  assert.ok(Array.isArray(json.fields));
});
