// SPDX-License-Identifier: Apache-2.0
// lint --fix --dry-run prints what the fixes would change as diff prints it and writes nothing;
// --diff=json gives diff --json's object; --diff after a real --fix prints the same; check --fix --dry-run too.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each run starts in a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const DOC = { blocks: [heading(2, 'Harbour'), heading(4, 'Fuel'), para('Send an e-mail to the harbour.')] };
const CLEAN = { blocks: [heading(2, 'Harbour'), para('Send an email to the harbour.')] };

/** A temp git root holding `docs` (name to doc) and a portable-doc.json with the team's terms. */
function repo(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-diff-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: { 'e-mail': 'email' } } }));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}
const text = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

test('lint --fix --dry-run prints the changed heading level and the changed word, writes nothing and exits 1', async () => {
  const dir = repo({ 'doc.json': DOC });
  const before = text(dir, 'doc.json');
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'doc.json → doc.json fixed: 0 added, 0 removed, 0 moved, 2 changed',
    '~ heading at [1]: level: 4 → 3',
    '~ paragraph at [2]: content: Send an [-e-mail-]{+email+} to the harbour.',
  ]);
  assert.equal(text(dir, 'doc.json'), before);
});

test('lint --fix --dry-run --diff=json gives what diff --json gives between the doc and its fixed copy', async () => {
  const dir = repo({ 'doc.json': DOC });
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run', '--diff=json']);
  assert.equal(r.status, 1, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.equal((await call(dir, ['lint', 'doc.json', '--fix', '-o', 'fixed.json'])).status, 0);
  const want = JSON.parse((await call(dir, ['diff', 'doc.json', 'fixed.json', '--json'])).stdout);
  assert.equal(got.equal, false);
  assert.deepEqual([got.summary, got.changes], [want.summary, want.changes]);
  assert.equal(got.changes.length, 2);
});

test('lint --fix --dry-run on a clean doc prints nothing and exits 0', async () => {
  const dir = repo({ 'clean.json': CLEAN });
  const r = await call(dir, ['lint', 'clean.json', '--fix', '--dry-run']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
});

test('lint --fix --write --diff writes the fix, then prints the diff; the problems left go to stderr', async () => {
  const dir = repo({ 'doc.json': DOC, 'clean.json': CLEAN });
  const r = await call(dir, ['lint', 'doc.json', 'clean.json', '--fix', '--write', '--diff']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^doc\.json → doc\.json fixed: 0 added, 0 removed, 0 moved, 2 changed\n/);
  assert.doesNotMatch(r.stdout, /clean\.json/);
  assert.equal(JSON.parse(text(dir, 'doc.json')).blocks[1].level, 3);
});

test('--dry-run and --diff refuse what they cannot go with', async () => {
  const dir = repo({ 'doc.json': DOC });
  for (const args of [['--dry-run'], ['--fix', '--dry-run', '--write'], ['--fix', '--diff'], ['--fix', '--dry-run', '--json'], ['--fix', '--dry-run', '--diff=html']]) {
    const r = await call(dir, ['lint', 'doc.json', ...args]).catch((error) => ({ status: 2, stderr: error.message }));
    assert.equal(r.status, 2, args.join(' '));
  }
  assert.equal(text(dir, 'doc.json'), JSON.stringify(DOC));
});

test('check --fix --dry-run prints the fixes as a diff, writes nothing and exits 1; 0 when nothing would change', async () => {
  const dir = repo({ 'doc.json': DOC });
  const r = await call(dir, ['check', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^doc\.json → doc\.json fixed: 0 added, 0 removed, 0 moved, 2 changed\n~ heading at \[1\]: level: 4 → 3\n/);
  assert.equal(text(dir, 'doc.json'), JSON.stringify(DOC));
  const clean = await call(repo({ 'clean.json': CLEAN }), ['check', 'clean.json', '--fix', '--dry-run']);
  assert.deepEqual([clean.status, clean.stdout], [0, '']);
});
