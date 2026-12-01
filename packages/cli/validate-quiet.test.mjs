// SPDX-License-Identifier: Apache-2.0
// validate --quiet leaves the valid docs out, so a big folder's CI log shows
// only the failures; --max-errors N lists at most N errors per doc, the rest
// counted. Text, --github and --json alike; exit codes do not change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-quiet-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (name, doc) => fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));

put('a.json', { blocks: [{ type: 'paragraph', text: 'One.' }] });
put('b.json', { blocks: [{ type: 'paragraph', text: 'Two.' }] });
put('c.json', { blocks: [{ type: 'paragraph', text: 'Three.' }] });
put('d.json', { blocks: ['n1', 'n2', 'n3', 'n4', 'n5'].map((type) => ({ type })) });
const bad = path.join(tmp, 'd.json');
const lines = (text) => text.trimEnd().split('\n');

test('validate --quiet prints only the failing doc, its five lines', async () => {
  const r = await call(['validate', '--quiet', tmp]);
  assert.equal(r.status, 1);
  const out = lines(r.stdout);
  assert.equal(out.length, 5);
  for (const l of out) assert.ok(l.startsWith(`${bad}: unknown_block_type at /blocks/`), l);
  assert.equal(lines((await call(['validate', tmp])).stdout).length, 8, 'without --quiet the three ok lines are there');
});

test('validate --max-errors 2 prints two errors and the rest counted', async () => {
  const r = await call(['validate', '--quiet', '--max-errors', '2', tmp]);
  assert.equal(r.status, 1);
  const out = lines(r.stdout);
  assert.equal(out.length, 3);
  assert.equal(out[2], `${bad}: 3 more errors, not listed`);
});

test('validate --json --quiet lists one file, and --max-errors cuts errors and sets more', async () => {
  const r = await call(['validate', '--json', '--quiet', '--max-errors=2', tmp]);
  assert.equal(r.status, 1);
  const json = JSON.parse(r.stdout);
  assert.equal(json.ok, false);
  assert.equal(json.files.length, 1);
  assert.equal(json.files[0].file, bad);
  assert.equal(json.files[0].errors.length, 2);
  assert.equal(json.files[0].more, 3);
});

test('validate --github --quiet prints no ok lines; --summary still counts every doc', async () => {
  const r = await call(['validate', '--github', '--quiet', '--summary', tmp]);
  assert.equal(r.status, 1);
  assert.ok(!r.stdout.includes(': ok'), r.stdout);
  assert.equal(r.stdout.split('\n').filter((l) => l.startsWith('::error')).length, 5);
  assert.match(r.stdout, /::notice title=summary::4 docs: 3 valid, 1 invalid, 0 unreadable/);
});

test('valid docs alone print nothing with --quiet and exit 0', async () => {
  const r = await call(['validate', '--quiet', path.join(tmp, 'a.json'), path.join(tmp, 'b.json')]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('explain takes --quiet and --max-errors too', async () => {
  const r = await call(['explain', '--quiet', '--max-errors', '1', tmp]);
  assert.equal(r.status, 1);
  assert.ok(!r.stdout.includes('nothing to explain'), r.stdout);
  assert.ok(r.stdout.startsWith(`${bad}: 5 errors\n`), r.stdout);
  assert.ok(r.stdout.includes('1. unknown_block_type'));
  assert.ok(!r.stdout.includes('2. unknown_block_type'));
  assert.ok(r.stdout.endsWith(`${bad}: 4 more errors, not listed\n`), r.stdout);
});

test('--max-errors takes a whole number from 1 to 1000', async () => {
  for (const n of ['0', '1001', 'x', '1.5']) {
    const r = await call(['validate', '--max-errors', n, tmp]);
    assert.equal(r.status, 2, n);
    assert.match(r.stderr, /--max-errors takes a whole number from 1 to 1000/);
  }
});
