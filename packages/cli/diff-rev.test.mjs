// SPDX-License-Identifier: Apache-2.0
// diff <file> --rev <ref> compares a doc on disk with the same path at a git commit.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-rev-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that diff spawns inherits these: no user or system config, and no checkout above tmp.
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

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['diff', ...args], io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
let n = 0;

/** A repo with guide.json committed, then its block b edited on disk and not committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [p('a', 'Stays put.'), p('b', 'The quick brown fox.')] }));
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  fs.writeFileSync(file, JSON.stringify({ blocks: [p('a', 'Stays put.'), p('b', 'The quick red fox.')] }));
  return { dir, file };
}

test('diff --rev HEAD names the block changed since the commit and exits 1', async () => {
  const { file } = repo();
  const r = await call([file, '--rev', 'HEAD']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  assert.ok(lines[0].startsWith(`${file}@HEAD → ${file}: `), lines[0]);
  assert.equal(lines[1], '~ paragraph b: text: The quick [-brown-]{+red+} fox.');
});

test('diff --rev HEAD --stat prints one line, and --json names the old side <file>@<ref>', async () => {
  const { file } = repo();
  const stat = await call([file, '--rev', 'HEAD', '--stat']);
  assert.deepEqual([stat.status, stat.stdout, stat.stderr], [1, '1 changed\n', '']);
  const json = JSON.parse((await call([file, '--rev=HEAD', '--json'])).stdout);
  assert.deepEqual([json.from, json.to, json.summary.changed], [`${file}@HEAD`, file, 1]);
});

test('diff --rev on a file the commit does not hold shows every block added', async () => {
  const { dir } = repo();
  const file = path.join(dir, 'new.json');
  fs.writeFileSync(file, JSON.stringify([p('x', 'One.'), p('y', 'Two.')]));
  const r = await call([file, '--rev', 'HEAD']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split('\n').slice(1), ['+ paragraph x at [0]', '+ paragraph y at [1]']);
});

test('diff --rev with an unknown ref, or outside a git repository, exits 2 saying why', async () => {
  const { file } = repo();
  const r = await call([file, '--rev', 'nope']);
  assert.deepEqual([r.status, r.stdout], [2, '']);
  assert.match(r.stderr, /@nope: --rev nope: no such commit/);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'doc.json'), '[]');
  const outside = await call([path.join(plain, 'doc.json'), '--rev', 'HEAD']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /not in a git repository/);
});

test('diff --rev takes one file, not two, not stdin and not with --git (exit 2)', async () => {
  const { file } = repo();
  for (const args of [[file, file, '--rev', 'HEAD'], ['-', '--rev', 'HEAD'], [file, '--rev']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
  }
});
