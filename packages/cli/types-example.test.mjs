import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('types <type> --example prints a block that validate passes, or exits 1 and says why', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const names = [...list.blocks.map((b) => b.type), ...list.aliases.map((a) => a.type)];
  assert.ok(names.length > 0, 'types lists no types');
  let printed = 0;
  for (const name of names) {
    const r = await call(['types', name, '--example']);
    if (r.status === 1) {
      assert.equal(r.stdout, '', name);
      assert.match(r.stderr, /no example for/, name);
      continue;
    }
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    const block = JSON.parse(r.stdout);
    const result = validate({ blocks: [block] });
    assert.ok(result.ok, `${name}: ${JSON.stringify(result.errors)}`);
    printed++;
  }
  assert.ok(printed > 0, 'no type printed an example');
});

test('paragraph, heading, image and callout print a block of their own type', async () => {
  for (const type of ['paragraph', 'heading', 'image', 'callout']) {
    const r = await call(['types', type, '--example']);
    assert.equal(r.status, 0, `${type}: ${r.stderr}`);
    assert.equal(JSON.parse(r.stdout).type, type);
  }
});

test('an alias prints the type it stands for, with the values it sets', async () => {
  const r = await call(['types', 'h2', '--example']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { type: 'heading', level: 2 });
});

test('--example needs a type, and an unknown type still exits 2', async () => {
  assert.equal((await call(['types', '--example'])).status, 2);
  const unknown = await call(['types', 'paragraf', '--example']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Did you mean paragraph\?/);
});
