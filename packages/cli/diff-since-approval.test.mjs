// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc on disk with its version at the newest commit where it was approved.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-since-approval-')));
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
const write = (file, blocks) => fs.writeFileSync(file, JSON.stringify({ blocks }));
let n = 0;

/**
 * A repo where guide.json is: 1 a draft, 2 approved, 3 edited (block b; renamed from `first` too when given),
 * 4 edited again (block c added). Returns its folder, the doc's path, git, and commit 2's hash.
 */
async function repo({ first = 'guide.json' } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = (m) => (git('add', '-A'), git('commit', '-q', '-m', m));
  let file = path.join(dir, first);
  write(file, [p('a', 'A first draft.'), p('b', 'The quick brown fox.')]);
  commit('1 draft');
  write(file, [p('a', 'Stays put.'), p('b', 'The quick brown fox.')]);
  const approve = await call('approve', [file, '--by', 'Ann', '--date', '2026-11-02']);
  assert.equal(approve.status, 0, approve.stderr);
  commit('2 approved');
  const approved = git('rev-parse', 'HEAD');
  if (first !== 'guide.json') git('mv', first, 'guide.json'), (file = path.join(dir, 'guide.json'));
  // One line per field, so git still sees the rename with an edit in the same commit.
  const edit = (change) => {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(doc.blocks);
    fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  };
  edit((blocks) => (blocks[1].text = 'The quick red fox.'));
  commit('3 edited');
  edit((blocks) => blocks.push(p('c', 'A new ending.')));
  commit('4 edited');
  return { dir, file, git, approved };
}

test('diff --since-approval shows only the changes since the commit where the doc was approved, and exits 1', async () => {
  const { file, approved } = await repo();
  const r = await diff([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, [
    `${file}@${approved.slice(0, 7)} → ${file}: 1 added, 0 removed, 0 moved, 1 changed`,
    '~ paragraph b: text: The quick [-brown-]{+red+} fox.',
    '+ paragraph c at [2]',
    '',
  ].join('\n'));
  // The draft's change to block a, before the approval, is not shown.
  assert.doesNotMatch(r.stdout, /draft|Stays put/);
});

test('diff --since-approval --markdown gives a review comment, and --json and --stat name the same changes', async () => {
  const { file } = await repo();
  const md = await diff([file, '--since-approval', '--markdown']);
  assert.equal(md.status, 1, md.stderr);
  const lines = md.stdout.trimEnd().split('\n');
  assert.match(lines[0], /: 1 added, 0 removed, 0 moved, 1 changed$/);
  assert.equal(lines[1], '');
  assert.deepEqual(lines.slice(2), ['- **changed** paragraph b: text: The quick ~~brown~~**red** fox\\.', '- **added** paragraph c at [2]']);
  const json = JSON.parse((await diff([file, '--since-approval', '--json'])).stdout);
  assert.deepEqual(json.summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
  assert.equal((await diff([file, '--since-approval', '--stat', '--ignore-ids'])).stdout, '1 added, 1 changed\n');
});

test('diff --since-approval follows the file across a rename', async () => {
  const { file, git, approved } = await repo({ first: 'draft.json' });
  assert.match(git('log', '--format=', '--name-status', '-1', 'HEAD~1'), /^R\d+\s+draft\.json\s+guide\.json$/m);
  const r = await diff([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.startsWith(`${file}@${approved.slice(0, 7)} → ${file}: 1 added, 0 removed, 0 moved, 1 changed\n`), r.stdout);
});

test('diff --since-approval on a doc approved now and unchanged since shows no changes', async () => {
  const { file, git } = await repo();
  assert.equal((await call('approve', [file, '--by', 'Ann', '--date', '2026-12-01'])).status, 0);
  git('commit', '-q', '-a', '-m', '5 approved again');
  const r = await diff([file, '--since-approval']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('diff --since-approval on a doc never approved, or approved only on disk, exits 2 naming why', async () => {
  const { dir, file, git } = await repo();
  const draft = path.join(dir, 'draft.json');
  write(draft, [p('a', 'Not approved.')]);
  git('add', '-A');
  git('commit', '-q', '-m', 'draft');
  const never = await diff([draft, '--since-approval']);
  assert.equal(never.status, 2);
  assert.equal(never.stdout, '');
  assert.match(never.stderr, /draft\.json: has no approval in meta\.approval/);
  // Approved on disk, but no commit holds that approval with its text.
  assert.equal((await call('approve', [draft, '--by', 'Ann', '--date', '2026-12-01'])).status, 0);
  const uncommitted = await diff([draft, '--since-approval', '--json']);
  assert.equal(uncommitted.status, 2);
  assert.match(JSON.parse(uncommitted.stdout).errors[0].message, /no commit in its git history .* holds it as approved/);
  // Outside a git repository.
  const plain = path.join(tmp, `plain-${n++}`);
  fs.mkdirSync(plain);
  fs.copyFileSync(file, path.join(plain, 'guide.json'));
  const outside = await diff([path.join(plain, 'guide.json'), '--since-approval']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /not in a git repository/);
});

test('diff --since-approval takes one file, not two, not stdin, not a folder and not with --rev or --git (exit 2)', async () => {
  const { dir, file } = await repo();
  for (const [args, why] of [
    [[file, file, '--since-approval'], /give one file with --since-approval/],
    [['-', '--since-approval'], /--since-approval compares a file, not stdin/],
    [[dir, '--since-approval'], /not a folder/],
    [[file, '--since-approval', '--rev', 'HEAD'], /--since-approval cannot go with --rev/],
  ]) {
    const r = await diff(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, why);
  }
});
