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

test('types <type> --example prints a block that validate passes, or exits 1 saying it cannot', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const names = [...list.blocks.map((b) => b.type), ...list.aliases.map((a) => a.type)];
  assert.ok(names.length > 0, 'types lists no types');
  for (const name of names) {
    const r = await call(['types', name, '--example']);
    if (r.status === 1) {
      assert.equal(r.stdout, '', name);
      assert.match(r.stderr, /no example for /, name);
      continue;
    }
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    const block = JSON.parse(r.stdout);
    const alias = list.aliases.find((a) => a.type === name);
    assert.equal(block.type, alias ? alias.aliasOf : name);
    const result = validate({ blocks: [block] });
    assert.ok(result.ok, `${name}: ${JSON.stringify(result.errors)}`);
  }
});

test('paragraph, heading, image and callout print a block; h2 prints a heading', async () => {
  for (const name of ['paragraph', 'heading', 'image', 'callout']) {
    const r = await call(['types', name, '--example']);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(JSON.parse(r.stdout).type, name);
  }
  const h2 = await call(['types', 'h2', '--example']);
  assert.equal(h2.status, 0, h2.stderr);
  assert.deepEqual(JSON.parse(h2.stdout), { type: 'heading', level: 2 });
});

test('--example needs a type, and --json without it is unchanged', async () => {
  assert.equal((await call(['types', '--example'])).status, 2);
  assert.equal((await call(['types', 'nope', '--example'])).status, 2);
  const json = JSON.parse((await call(['types', 'callout', '--json'])).stdout);
  assert.equal(json.type, 'callout');
  assert.ok(Array.isArray(json.fields));
});
