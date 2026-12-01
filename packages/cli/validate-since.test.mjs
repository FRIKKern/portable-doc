// SPDX-License-Identifier: Apache-2.0
// validate --since <ref> checks only the .json docs changed since the merge base of <ref> and HEAD,
// uncommitted edits included, for a pull-request gate. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const home = process.cwd();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-since-')));
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The git that validate spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: empty,
  GIT_CEILING_DIRECTORIES: tmp,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
});

const valid = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] });
const invalid = JSON.stringify({ blocks: [{ type: 'nope' }] });
let n = 0;

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  process.chdir(dir);
  try {
    r.status = await main(['validate', ...args], io);
  } finally {
    process.chdir(home);
  }
  return r;
}

/** A repo with a.json (valid) in its first commit, then b.json (invalid) and c.json (valid) in a second. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'a.json'), valid);
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  fs.writeFileSync(path.join(dir, 'b.json'), invalid);
  fs.writeFileSync(path.join(dir, 'c.json'), valid);
  git('add', '.');
  git('commit', '-q', '-m', 'two');
  return dir;
}

test('--since HEAD~1 checks the docs the last commit touched, and only those', async () => {
  const r = await call(repo(), ['--since', 'HEAD~1']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  assert.match(lines[0], /^b\.json: unknown_block_type at \/blocks\/0\/type/);
  assert.equal(lines[1], 'c.json: ok');
  assert.doesNotMatch(r.stdout, /a\.json/);
});

test('an uncommitted edit counts, read from the working tree', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'a.json'), invalid);
  const r = await call(dir, ['--since', 'HEAD', '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => [f.file, f.ok]), [['a.json', false]]);
});

test('a pathspec after -- narrows what is checked', async () => {
  const r = await call(repo(), ['--since', 'HEAD~1', '--', 'c.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'c.json: ok\n');
});

test('nothing changed since the ref prints nothing and exits 0', async () => {
  const r = await call(repo(), ['--since', 'HEAD']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('an unknown ref exits 2 with plain words', async () => {
  const r = await call(repo(), ['--since', 'nope']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /--since nope: no such commit in this checkout/);
});

test('--since cannot go with --staged', async () => {
  const r = await call(repo(), ['--since', 'HEAD~1', '--staged']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since and --staged cannot be used together/);
});

test('outside a git checkout it exits 2 with plain words', async () => {
  const dir = path.join(tmp, 'plain');
  fs.mkdirSync(dir);
  const r = await call(dir, ['--since', 'HEAD']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since needs a git checkout/);
});
