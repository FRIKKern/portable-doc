// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc on disk with its newest approved version in git.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-approval-')));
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

async function call(command, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main([command, ...args], io);
  return r;
}
const diff = (args) => call('diff', args);

const p = (id, text) => ({ id, type: 'paragraph', text });
const doc = (...blocks) => JSON.stringify({ blocks }, null, 2);
let n = 0;

/** A repo with docs/guide.json committed four times: a draft, the approved text (commit 2), then two edits (the first maybe with a rename). */
async function repo({ approve = true, renameTo } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  let file = path.join(dir, 'docs', 'guide.json');
  const commit = (m) => (git('add', '-A'), git('commit', '-q', '-m', m), git('rev-parse', 'HEAD').trim());
  fs.writeFileSync(file, doc(p('a', 'A draft.'), p('b', 'The quick brown fox.')));
  commit('one');
  fs.writeFileSync(file, doc(p('a', 'The final words.'), p('b', 'The quick brown fox.')));
  if (approve) {
    const r = await call('approve', [file, '--by', 'Ana', '--date', '2026-12-01']);
    assert.equal(r.status, 0, r.stderr);
  }
  const approved = commit('two');
  // Renamed in the same commit as the first edit, so no commit holds the approved text under the new name.
  if (renameTo) {
    const to = path.join(dir, 'docs', renameTo);
    git('mv', file, to);
    file = to;
  }
  const edit = (blocks) => {
    const now = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...now, blocks }, null, 2));
  };
  edit([p('a', 'The final words.'), p('b', 'The quick red fox.')]);
  commit('three');
  edit([p('a', 'The final words.'), p('b', 'The quick red fox.'), p('c', 'A new ending.')]);
  commit('four');
  return { dir, file, approved };
}

test('diff --since-approval shows only the changes since the approved commit', async () => {
  const { file, approved } = await repo();
  const r = await diff([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `docs/guide.json@${approved.slice(0, 7)} → ${file}: 1 added, 0 removed, 0 moved, 1 changed`);
  assert.deepEqual(lines.slice(1), ['~ paragraph b: text: The quick [-brown-]{+red+} fox.', '+ paragraph c at [2]']);
  // The draft before the approval never shows: block a's change came before it.
  assert.doesNotMatch(r.stdout, /draft/);
});

test('diff --since-approval --markdown gives a review comment', async () => {
  const { file } = await repo();
  const r = await diff([file, '--since-approval', '--markdown']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines[0], /^docs\\\/guide\\\.json\\@[0-9a-f]{7} → .*: 1 added, 0 removed, 0 moved, 1 changed$/);
  assert.equal(lines[1], '');
  assert.equal(lines.length, 4, r.stdout);
  assert.ok(lines.slice(2).every((l) => l.startsWith('- **')), r.stdout);
});

test('diff --since-approval follows a rename after the approval', async () => {
  const { file, approved } = await repo({ renameTo: 'handbook.json' });
  const r = await diff([file, '--since-approval', '--stat']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '1 added, 1 changed\n');
  const named = await diff([file, '--since-approval']);
  assert.ok(named.stdout.startsWith(`docs/guide.json@${approved.slice(0, 7)} → `), named.stdout);
});

test('diff --since-approval goes with --ignore-ids', async () => {
  const { file } = await repo();
  const r = await diff([file, '--since-approval', '--ignore-ids', '--stat']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '1 added, 1 changed\n');
});

test('a doc never approved exits 2 naming why', async () => {
  const { file } = await repo({ approve: false });
  const r = await diff([file, '--since-approval']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /never approved in its last 500 commits/);
  assert.match(r.stderr, /portable-doc approve/);
});

test('--since-approval takes one doc and not --rev', async () => {
  const { file } = await repo();
  for (const args of [[file, file, '--since-approval'], [file, '--since-approval', '--rev', 'HEAD'], ['-', '--since-approval']]) {
    const r = await diff(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--since-approval/);
  }
});
