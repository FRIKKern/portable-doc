// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc on disk with its version at the newest git commit where its
// meta.approval matched its content, renames followed. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { approved } from './approval.js';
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

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['diff', ...args], io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const LONG = 'Staff get twenty-five days of paid leave each calendar year, booked with their team lead at least two weeks ahead.';
let n = 0;

/**
 * A repo whose policy was drafted (commit 1), approved (2), edited (3), then given a new block (4),
 * with `rename` moved from guide.json to policy.json in commit 4. Returns the file's path now and commit 2's hash.
 */
function repo({ rename = false, approve = true } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  let file = path.join(dir, 'guide.json');
  const save = (doc, message) => {
    fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  save({ title: 'Leave', blocks: [p('a', 'A draft.'), p('b', LONG), p('c', 'Ask HR when unsure.')] }, 'one');
  const base = { title: 'Leave', blocks: [p('a', 'Leave policy.'), p('b', LONG), p('c', 'Ask HR when unsure.')] };
  const stamped = approve ? approved(base, { by: 'Ana', date: '2026-12-05' }) : base;
  save(stamped, 'two');
  const two = git('rev-parse', 'HEAD').trim();
  save({ ...stamped, blocks: [stamped.blocks[0], p('b', LONG.replace('twenty-five', 'thirty')), stamped.blocks[2]] }, 'three');
  const now = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (rename) {
    git('mv', 'guide.json', 'policy.json');
    file = path.join(dir, 'policy.json');
  }
  save({ ...now, blocks: [...now.blocks, p('d', 'Unused days carry over.')] }, 'four');
  return { file, two: two.slice(0, 7) };
}

test('diff --since-approval shows only the changes since the approved commit and exits 1', async () => {
  const { file, two } = repo();
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines[0].startsWith(`${file}@${two} → ${file}: `), lines[0]);
  assert.equal(lines.length, 3, r.stdout);
  assert.ok(lines[1].startsWith('~ paragraph b: text: Staff get [-twenty-five-]{+thirty+} days'), lines[1]);
  assert.equal(lines[2], '+ paragraph d at [3]');
});

test('diff --since-approval --markdown gives a review comment, and works with --ignore-ids', async () => {
  const { file, two } = repo();
  const r = await call([file, '--since-approval', '--markdown']);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.includes(`@${two} → `), r.stdout);
  assert.match(r.stdout, /\n- .*thirty/);
  assert.doesNotMatch(r.stdout, /draft/i);
  const ids = await call([file, '--since-approval', '--ignore-ids', '--stat']);
  assert.deepEqual([ids.status, ids.stderr], [1, '']);
  assert.match(ids.stdout, /1 added/);
});

test('diff --since-approval follows a rename between commits', async () => {
  const { file, two } = repo({ rename: true });
  assert.equal(path.basename(file), 'policy.json');
  const r = await call([file, '--since-approval', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const json = JSON.parse(r.stdout);
  assert.deepEqual([json.from, json.summary.added, json.summary.changed, json.summary.removed], [`${file}@${two}`, 1, 1, 0]);
});

test('a doc never approved, or outside git, exits 2 naming why; --rev and stdin are refused', async () => {
  const { file } = repo({ approve: false });
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /never approved in its git history/);
  const loose = path.join(tmp, 'loose.json');
  fs.writeFileSync(loose, '[]');
  const out = await call([loose, '--since-approval']);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /not in a git repository/);
  for (const [args, why] of [[[file, '--since-approval', '--rev', 'HEAD'], /cannot go with --rev/], [['-', '--since-approval'], /not stdin/], [[file, file, '--since-approval'], /give one file with --since-approval/]]) {
    const bad = await call(args);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, why);
  }
});
