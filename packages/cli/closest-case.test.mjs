import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES } from '@portable-doc/validate';
import { main } from './index.js';
import { closest } from './shared.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '[]', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('closest ignores case and returns the name as written', () => {
  assert.equal(closest('NOT_A_DOC', CODES), 'not_a_doc');
  assert.equal(closest('Image', ['image', 'Image2']), 'image');
  assert.equal(closest('ZZZZ', ['image']), undefined);
});

test('closest counts an astral character as one edit', () => {
  assert.equal(closest('😀x', ['😀y']), '😀y');
  assert.equal(closest('😀😀😀', ['abc']), undefined);
});

test('a name in capitals gets the lowercase name in the hint, and stays unknown', async () => {
  const code = await call(['codes', 'NOT_A_DOC']);
  assert.equal(code.status, 2);
  assert.match(code.stderr, /unknown reason code "NOT_A_DOC"\nDid you mean not_a_doc\?\n/);
  const type = await call(['types', 'IMAGE']);
  assert.equal(type.status, 2);
  assert.match(type.stderr, /unknown block type "IMAGE"\nDid you mean image\?\n/);
  const command = await call(['VALIDATE']);
  assert.equal(command.status, 2);
  assert.match(command.stderr, /^portable-doc: unknown command "VALIDATE"\nDid you mean validate\?\n/);
  const flag = await call(['validate', '--JSON', '-']);
  assert.equal(flag.status, 2);
  assert.match(flag.stderr, /unknown option --JSON\nDid you mean --json\?\n/);
});
