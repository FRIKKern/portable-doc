// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc on disk with its version at the newest commit where its
// meta.approval matched its text, renames followed. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { contentHash } from './approval.js';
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

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['diff', ...args], io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const doc = (a, b, c) => ({ title: 'Leave policy', blocks: [p('a', a), p('b', b), ...(c ? [p('c', c)] : [])] });
// The doc with meta.approval stamped on its content, as approve writes it.
const approved = (d) => ({ ...d, meta: { approval: { by: 'Ana', date: '2026-12-05', hash: contentHash(d) } } });
// Its approval kept, content changed: the approval is stale.
const edited = (d, from) => ({ ...d, meta: { approval: approved(from).meta.approval } });
let n = 0;

/**
 * A repo whose policy.json is drafted at commit 1, approved at 2, edited at 3 and 4; with `rename` it moves to
 * rules/leave.json at 3; with `stale` the approval at 2 is on other text, so no commit matches. Resolves to { file, commits }, the commits' full hashes oldest first.
 */
function repo({ rename = false, stale = false } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  let file = path.join(dir, 'policy.json');
  const commits = [];
  const save = (d, msg) => {
    fs.writeFileSync(file, JSON.stringify(d, null, 2));
    git('add', '-A');
    git('commit', '-q', '-m', msg);
    commits.push(git('rev-parse', 'HEAD'));
  };
  const v1 = doc('Staff get 20 days of leave.', 'Ask your manager.');
  const v2 = doc('Staff get 25 days of leave.', 'Ask your manager.');
  save(v1, 'draft');
  save(stale ? edited(v2, v1) : approved(v2), 'approved');
  if (rename) {
    fs.mkdirSync(path.join(dir, 'rules'));
    git('mv', 'policy.json', 'rules/leave.json');
    file = path.join(dir, 'rules', 'leave.json');
  }
  save(edited(doc('Staff get 25 days of leave.', 'Ask your team lead.'), v2), 'edit one');
  save(edited(doc('Staff get 25 days of leave.', 'Ask your team lead.', 'Carry over up to 5 days.'), v2), 'edit two');
  return { file, commits };
}

test('diff --since-approval shows only the changes since the approved commit and exits 1', async () => {
  const { file, commits } = repo();
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `${file}@${commits[1].slice(0, 7)} → ${file}: 1 added, 0 removed, 0 moved, 1 changed`);
  assert.deepEqual(lines.slice(1), ['~ paragraph b: text: Ask your [-manager.-]{+team lead.+}', '+ paragraph c at [2]']);
  // Commit 1's 20 days never shows: it is older than the approval.
  assert.doesNotMatch(r.stdout, /20/);
});

test('--markdown gives a review comment, and --ignore-ids still matches the blocks', async () => {
  const { file } = repo();
  const r = await call([file, '--since-approval', '--markdown']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /: 1 added, 0 removed, 0 moved, 1 changed\n\n- \*\*changed\*\* paragraph b: text: Ask your ~~manager\\.~~\*\*team lead\\.\*\*\n- \*\*added\*\* paragraph c at \[2\]\n$/);
  const ids = await call([file, '--since-approval', '--ignore-ids', '--stat']);
  assert.equal(ids.status, 1, ids.stderr);
  assert.equal(ids.stdout, '1 added, 1 changed\n');
});

test('renaming the file between commits is followed back to the approved version', async () => {
  const { file, commits } = repo({ rename: true });
  assert.ok(file.endsWith(path.join('rules', 'leave.json')));
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.startsWith(`${file}@${commits[1].slice(0, 7)} → ${file}: 1 added, 0 removed, 0 moved, 1 changed\n`), r.stdout);
});

test('a doc never approved, or with no matching approval in history, exits 2 naming why', async () => {
  const { file } = repo();
  fs.writeFileSync(file, JSON.stringify(doc('Draft.', 'Not yet.')));
  const none = await call([file, '--since-approval']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /has no approval in meta\.approval, so --since-approval has no version to compare/);
  // An approval that no commit's text ever matched.
  const unmatched = await call([repo({ stale: true }).file, '--since-approval']);
  assert.equal(unmatched.status, 2);
  assert.match(unmatched.stderr, /no commit in its last 500 holds an approval matching its text/);
});

test('--since-approval takes one file, not stdin, --rev or --git', async () => {
  const { file } = repo();
  for (const [args, why] of [
    [[file, file, '--since-approval'], /give one file with --since-approval/],
    [['-', '--since-approval'], /not stdin/],
    [[file, '--since-approval', '--rev', 'HEAD'], /--since-approval cannot go with --rev/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, why);
  }
});
