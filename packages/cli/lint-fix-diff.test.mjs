// SPDX-License-Identifier: Apache-2.0
// lint --fix --dry-run and --diff, and check --fix --dry-run: the fixes printed as portable-doc diff prints
// them, nothing written by a dry run, and exit 1 when anything would change.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each test runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value) => ({ type: 'text', value });
const heading = (level, value) => ({ type: 'heading', level, content: [text(value)] });
// An h2 then an h4 (the jump lint --fix makes h3) and e-mail, which the team's terms make email.
const NEEDS_FIX = { blocks: [heading(2, 'Harbour'), heading(4, 'Fuel'), { type: 'paragraph', content: [text('Send an e-mail to the harbour master.')] }] };
const CLEAN = { blocks: [heading(2, 'Harbour'), { type: 'paragraph', content: [text('Send an email to the harbour master.')] }] };

/** A temp git root holding `docs` (file name to doc) and a portable-doc.json whose lint.terms replaces e-mail. */
function repo(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-diff-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: { 'e-mail': 'email' } } }));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  return dir;
}
const textOf = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

test('lint --fix --dry-run prints the changed heading level and the changed word as diff does, writes nothing and exits 1', async () => {
  const dir = repo({ 'doc.json': NEEDS_FIX });
  const before = textOf(dir, 'doc.json');
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], 'doc.json → doc.json fixed: 0 added, 0 removed, 0 moved, 2 changed');
  assert.equal(lines[1], '~ heading at [1]: level: 4 → 3');
  assert.match(lines[2], /^~ paragraph at \[2\]: content: .*\[-e-mail-\]\{\+email\+\}/);
  assert.equal(lines.length, 3);
  assert.equal(textOf(dir, 'doc.json'), before);
});

test('lint --fix --dry-run --diff=json gives the rows diff --json gives between the doc and its fixed copy', async () => {
  const dir = repo({ 'doc.json': NEEDS_FIX });
  const before = textOf(dir, 'doc.json');
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run', '--diff=json']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(textOf(dir, 'doc.json'), before);
  const dry = JSON.parse(r.stdout);

  const fixed = await call(dir, ['lint', 'doc.json', '--fix', '-o', 'fixed.json']);
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  const diff = await call(dir, ['diff', 'doc.json', 'fixed.json', '--json']);
  assert.equal(diff.status, 1, diff.stdout + diff.stderr);
  const want = JSON.parse(diff.stdout);
  assert.deepEqual(dry.changes, want.changes);
  assert.deepEqual(dry.summary, want.summary);
  assert.equal(dry.equal, false);
  assert.deepEqual([dry.from, dry.to], ['doc.json', 'doc.json fixed']);
});

test('lint --fix --dry-run on a clean doc prints nothing and exits 0', async () => {
  const dir = repo({ 'doc.json': CLEAN });
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
});

test('lint --fix --write --diff writes the fix, then prints the same listing as the dry run', async () => {
  const dir = repo({ 'doc.json': NEEDS_FIX });
  const dry = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--write', '--diff']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, dry.stdout);
  assert.deepEqual(JSON.parse(textOf(dir, 'doc.json')).blocks[1], heading(3, 'Fuel'));
});

test('check --fix --dry-run prints the fixes as a diff, writes nothing and exits 1; a clean folder exits 0', async () => {
  const dir = repo({ 'doc.json': NEEDS_FIX });
  const before = textOf(dir, 'doc.json');
  const r = await call(dir, ['check', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^doc\.json → doc\.json fixed: 0 added, 0 removed, 0 moved, 2 changed\n~ heading at \[1\]: level: 4 → 3\n/);
  assert.equal(textOf(dir, 'doc.json'), before);

  const clean = repo({ 'doc.json': CLEAN });
  const ok = await call(clean, ['check', 'doc.json', '--fix', '--dry-run']);
  assert.deepEqual([ok.status, ok.stdout, ok.stderr], [0, '', '']);
});

test('--dry-run and --diff need --fix; --dry-run takes no -o, --write or --json', async () => {
  const dir = repo({ 'doc.json': NEEDS_FIX });
  for (const args of [['--dry-run'], ['--diff'], ['--fix', '--dry-run', '--write'], ['--fix', '--dry-run', '--json'], ['--fix', '--diff'], ['--fix', '--write', '--diff=html']]) {
    const r = await call(dir, ['lint', 'doc.json', ...args]);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
  for (const args of [['--dry-run'], ['--fix', '--diff'], ['--fix', '--dry-run', '--json']]) {
    const r = await call(dir, ['check', 'doc.json', ...args]);
    assert.equal(r.status, 2, `check ${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
});
