import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES, validate } from '@portable-doc/validate';
import { codeDetail } from './commands/codes.js';
import { main } from './index.js';
import { refusedWhen } from './words.js';

async function call(args, stdin = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => stdin, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('codes duplicate_block_id --example prints the example doc alone, and validate gives it duplicate_block_id', async () => {
  const r = await call(['codes', 'duplicate_block_id', '--example']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc, codeDetail('duplicate_block_id').example.doc);
  assert.deepEqual([...new Set(validate(doc).errors.map((e) => e.code))], ['duplicate_block_id']);
  const piped = await call(['explain', '-'], r.stdout);
  assert.equal(piped.status, 1, piped.stderr);
  assert.match(piped.stdout, /duplicate_block_id at \/blocks\/1\/id/);
});

test('codes --markdown prints a header row and one linked row per code', async () => {
  const r = await call(['codes', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, 2), ['| code | refused when |', '|---|---|']);
  assert.equal(lines.length, 2 + CODES.length);
  CODES.forEach((code, i) => {
    assert.ok(lines[2 + i].startsWith(`| [\`${code}\`](codes.html#${code}) | `), lines[2 + i]);
    assert.ok(lines[2 + i].endsWith(' |'), lines[2 + i]);
    assert.ok(lines[2 + i].includes(refusedWhen(code).replace(/\s+/g, ' ').replace(/\|/g, '\\|')), lines[2 + i]);
  });
});

test('--example without a code, or --markdown with one, is a usage error', async () => {
  for (const args of [['codes', '--example'], ['codes', 'too_deep', '--example', '--json'], ['codes', 'too_deep', '--markdown'], ['codes', '--markdown', '--json']]) {
    const r = await call(args);
    assert.deepEqual([r.status, r.stdout], [2, ''], args.join(' '));
    assert.match(r.stderr, /^portable-doc codes: /, args.join(' '));
  }
  assert.match((await call(['codes', '--example'])).stderr, /--example needs a code/);
});
