// SPDX-License-Identifier: Apache-2.0
// lint --fix --dry-run and check --fix --dry-run print what the fixes would change as diff prints
// it and write nothing; --diff=json gives diff --json's object; --diff after a real --fix prints the same.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each test runs the CLI from a temp folder with a .git in it, so the config search stops there.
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
const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const messy = { blocks: [heading(2, 'Harbour'), heading(4, 'Tides'), words('Send an e-mail to the harbour master.')] };
const clean = { blocks: [heading(2, 'Harbour'), heading(3, 'Tides'), words('Send an email to the harbour master.')] };

/** A temp git root holding doc.json and a portable-doc.json whose terms replace e-mail. */
function repo(doc = messy) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-diff-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: { 'e-mail': 'email' } } }));
  return dir;
}
const withRepo = (doc, fn) => {
  const dir = repo(doc);
  return fn(dir, fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
};

test('lint --fix --dry-run prints the changed heading level and the changed word, writes nothing and exits 1', () =>
  withRepo(messy, async (dir, before) => {
    const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
    assert.equal(r.status, 1, r.stderr);
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines[0], 'doc.json → doc.json (fixed): 0 added, 0 removed, 0 moved, 2 changed');
    assert.ok(lines.some((l) => l.startsWith('~ heading at [1]: ') && l.includes('level: 4 → 3')), r.stdout);
    assert.ok(lines.some((l) => l.startsWith('~ paragraph at [2]: ') && l.includes('[-e-mail-]{+email+}')), r.stdout);
    assert.equal(lines.length, 3, r.stdout);
    assert.match(r.stderr, /doc\.json: would fix heading-jump at \/blocks\/1/);
    assert.equal(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'), before, 'the doc is untouched');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['.git', 'doc.json', 'portable-doc.json']);
  }));

test('lint --fix --dry-run --diff=json gives the rows diff --json gives between the doc and its fixed copy', () =>
  withRepo(messy, async (dir) => {
    const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run', '--diff=json']);
    assert.equal(r.status, 1, r.stderr);
    const dry = JSON.parse(r.stdout);
    assert.equal((await call(dir, ['lint', 'doc.json', '--fix', '-o', 'fixed.json'])).status, 0);
    const diff = await call(dir, ['diff', 'doc.json', 'fixed.json', '--json']);
    assert.equal(diff.status, 1, diff.stderr);
    const want = JSON.parse(diff.stdout);
    assert.deepEqual(dry.changes, want.changes);
    assert.deepEqual(dry.summary, want.summary);
    assert.equal(dry.equal, false);
  }));

test('lint --fix --dry-run on a clean doc prints nothing and exits 0', () =>
  withRepo(clean, async (dir) => {
    const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
  }));

test('lint --fix --write --diff writes the fixes and prints the same diff the dry run printed', () =>
  withRepo(messy, async (dir) => {
    const dry = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
    const r = await call(dir, ['lint', 'doc.json', '--fix', '--write', '--diff']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, dry.stdout);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), clean);
  }));

test('check --fix --dry-run prints the same diff, writes nothing and exits 1; 0 on a clean doc', async () => {
  await withRepo(messy, async (dir, before) => {
    const lint = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
    const r = await call(dir, ['check', 'doc.json', '--fix', '--dry-run']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, lint.stdout);
    assert.equal(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'), before, 'the doc is untouched');
    const json = await call(dir, ['check', 'doc.json', '--fix', '--dry-run', '--diff=json']);
    assert.equal(json.status, 1, json.stderr);
    assert.equal(JSON.parse(json.stdout)[0].summary.changed, 2);
  });
  await withRepo(clean, async (dir) => {
    const r = await call(dir, ['check', 'doc.json', '--fix', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
  });
});

test('--dry-run and --diff need --fix, and --dry-run cannot go with --write', () =>
  withRepo(messy, async (dir) => {
    for (const args of [
      ['lint', 'doc.json', '--dry-run'],
      ['lint', 'doc.json', '--fix', '--dry-run', '--write'],
      ['lint', 'doc.json', '--fix', '--diff'],
      ['lint', 'doc.json', '--fix', '--dry-run', '--diff=html'],
      ['check', 'doc.json', '--dry-run'],
      ['check', 'doc.json', '--fix', '--dry-run', '--json'],
    ]) {
      const r = await call(dir, args);
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    }
  }));
