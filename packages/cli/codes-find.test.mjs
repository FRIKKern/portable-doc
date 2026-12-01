import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCodes, listCodes } from './commands/codes.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const listed = (stdout) => stdout.split('\n').filter((line) => /^ {2}[a-z_]+ /.test(line)).map((line) => line.trim().split(' ')[0]);

test('codes --find duplicate lists duplicate_block_id first, in the two-column list', async () => {
  const r = await call(['codes', '--find', 'duplicate']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Reason codes:\n {2}duplicate_block_id +\S/);
  assert.equal(listed(r.stdout)[0], 'duplicate_block_id');
});

test('codes --find "block id" lists only codes whose name or meaning holds both words, any case', async () => {
  const r = await call(['codes', '--find', 'Block ID']);
  assert.equal(r.status, 0, r.stderr);
  const codes = listed(r.stdout);
  assert.ok(codes.includes('duplicate_block_id'), r.stdout);
  const all = listCodes().codes;
  for (const code of codes) {
    const { meaning } = all.find((c) => c.code === code);
    const text = `${code.replace(/_/g, ' ')} ${meaning}`.toLowerCase();
    assert.ok(text.includes('block') && text.includes('id'), code);
  }
  assert.ok(codes.length < all.length);
  assert.deepEqual(codes, findCodes(listCodes(), 'block id').codes.map((c) => c.code));
});

test('codes --find zzz exits 1 and says no code holds the words', async () => {
  const r = await call(['codes', '--find', 'zzz']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'portable-doc codes: no reason code holds "zzz"\n');
});

test('codes --find with --markdown prints a table of the matches only, and --json the same list', async () => {
  const r = await call(['codes', '--find', 'duplicate', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split('\n').filter((line) => line.startsWith('| ['));
  const found = findCodes(listCodes(), 'duplicate').codes;
  assert.equal(rows.length, found.length);
  assert.ok(rows[0].startsWith('| [`duplicate_block_id`]'), rows[0]);
  const json = JSON.parse((await call(['codes', '--find', 'duplicate', '--json'])).stdout);
  assert.deepEqual(json, { codes: found });
});

test('codes --find with a code is a usage error', async () => {
  const r = await call(['codes', 'too_deep', '--find', 'deep']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--find takes no code/);
});
