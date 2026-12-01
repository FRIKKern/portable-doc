import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES, validate } from '@portable-doc/validate';
import { codeDetail } from './commands/codes.js';
import { main } from './index.js';
import { refusedWhen } from './words.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('codes lists every reason code once, with the words explain uses, and --json the same list', async () => {
  const r = await call(['codes']);
  assert.equal(r.status, 0, r.stderr);
  for (const code of CODES) {
    const lines = r.stdout.split('\n').filter((line) => line.startsWith(`  ${code} `));
    assert.equal(lines.length, 1, `${code}: ${lines.length} lines`);
    assert.ok(lines[0].endsWith(refusedWhen(code)), lines[0]);
  }
  const json = JSON.parse((await call(['codes', '--json'])).stdout);
  assert.deepEqual(json.codes.map((c) => c.code), [...CODES]);
  assert.ok(json.codes.every((c) => c.meaning !== ''));
});

test('codes duplicate_block_id prints its meaning, an example with the error validate gives, and the fix', async () => {
  const r = await call(['codes', 'duplicate_block_id']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^duplicate_block_id\n/);
  assert.ok(r.stdout.includes(`Refused when ${refusedWhen('duplicate_block_id')}.`), r.stdout);
  assert.match(r.stdout, /Example: +\{"blocks":/);
  assert.match(r.stdout, /Gives: +duplicate_block_id at \/blocks\/1\/id: id "intro" is already used at \/blocks\/0\/id\n/);
  assert.match(r.stdout, /Fix: +\S/);
});

test('every code has an example doc that validate refuses with that code alone', () => {
  for (const code of CODES) {
    const detail = codeDetail(code);
    assert.ok(detail, `${code}: no example`);
    assert.ok(detail.example.errors.length > 0, `${code}: the example is valid`);
    assert.deepEqual([...new Set(validate(detail.example.doc).errors.map((e) => e.code))], [code], code);
  }
});

test('codes too_dep exits 2 and suggests too_deep; two codes are a usage error', async () => {
  const typo = await call(['codes', 'too_dep']);
  assert.deepEqual([typo.status, typo.stdout], [2, '']);
  assert.equal(typo.stderr, 'portable-doc codes: unknown reason code "too_dep"\nDid you mean too_deep?\n');
  const far = await call(['codes', 'zzzzzzzz']);
  assert.equal(far.status, 2);
  assert.match(far.stderr, /Run "portable-doc codes" for the list\./);
  assert.equal((await call(['codes', 'too_deep', 'not_a_doc'])).status, 2);
});
