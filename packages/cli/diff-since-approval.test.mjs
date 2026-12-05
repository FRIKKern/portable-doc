// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc with its version at the newest git commit where its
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
const doc = (a, b, c) => ({ title: 'Leave policy', blocks: [p('a', a), p('b', b), p('c', c)] });
let n = 0;

/**
 * A repo whose policy.json is drafted at commit 1, approved at 2, then edited at 3 (block a) and 4 (block c),
 * each edit keeping the now stale approval. `rename`: commit 3 also moves it to rules/leave.json.
 */
function repo({ rename = false } = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  let file = path.join(dir, 'policy.json');
  const commit = (value, message) => {
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  commit(doc('Draft.', 'Staff get 20 days.', 'Ask your lead.'), 'one');
  const stamp = approved(doc('Leave is paid.', 'Staff get 25 days.', 'Ask your lead.'), { by: 'Ada', date: '2026-11-01' }).meta.approval;
  const withStamp = (value) => ({ ...value, meta: { approval: stamp } });
  commit(withStamp(doc('Leave is paid.', 'Staff get 25 days.', 'Ask your lead.')), 'two');
  if (rename) {
    fs.mkdirSync(path.join(dir, 'rules'));
    git('mv', 'policy.json', 'rules/leave.json');
    file = path.join(dir, 'rules', 'leave.json');
  }
  commit(withStamp(doc('Leave is fully paid.', 'Staff get 25 days.', 'Ask your lead.')), 'three');
  commit(withStamp(doc('Leave is fully paid.', 'Staff get 25 days.', 'Ask HR.')), 'four');
  const two = git('rev-parse', '--short=12', 'HEAD~2').trim();
  return { dir, file, two };
}

test('diff --since-approval shows the changes since the approved commit only, and exits 1', async () => {
  const { file, two } = repo();
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `${file}@${two} → ${file}: 0 added, 0 removed, 0 moved, 2 changed`);
  assert.deepEqual(lines.slice(1), ['~ paragraph a: text: Leave is {+fully +}paid.', '~ paragraph c: text: Ask [-your lead.-]{+HR.+}']);
});

test('diff --since-approval --markdown gives a review comment, and goes with --ignore-ids', async () => {
  const { file, two } = repo();
  const md = await call([file, '--since-approval', '--markdown']);
  assert.equal(md.status, 1, md.stderr);
  // The first line names the sides (Markdown-escaped) with the approved commit, then one bullet per block.
  const lines = md.stdout.trimEnd().split('\n');
  assert.ok(lines[0].includes(`${two} → `) && lines[0].endsWith(': 0 added, 0 removed, 0 moved, 2 changed'), lines[0]);
  assert.deepEqual(lines.slice(2), ['- **changed** paragraph a: text: Leave is **fully** paid\\.', '- **changed** paragraph c: text: Ask ~~your lead\\.~~**HR\\.**']);
  assert.ok(!md.stdout.includes('25 days'), md.stdout);
  // Without ids, an edited block pairs by its text, as diff --ignore-ids pairs any two docs.
  const stat = await call([file, '--since-approval', '--ignore-ids', '--stat']);
  assert.deepEqual([stat.status, stat.stdout], [1, '1 added, 1 removed, 1 changed\n']);
});

test('diff --since-approval follows the file across a rename', async () => {
  const { file, two } = repo({ rename: true });
  assert.ok(file.endsWith(path.join('rules', 'leave.json')));
  const r = await call([file, '--since-approval', '--stat']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '2 changed\n', '']);
  const json = JSON.parse((await call([file, '--since-approval', '--json'])).stdout);
  assert.equal(json.from, `${file}@${two}`);
});

test('diff --since-approval on a doc never approved, or with no matching commit, exits 2 naming why', async () => {
  const { dir } = repo();
  const never = path.join(dir, 'never.json');
  fs.writeFileSync(never, JSON.stringify(doc('One.', 'Two.', 'Three.')));
  const r = await call([never, '--since-approval']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /never\.json has no approval/);
  // Stamped but never committed while matching: no commit in its history holds it approved.
  const loose = path.join(dir, 'loose.json');
  const stale = approved(doc('One.', 'Two.', 'Three.'), { by: 'Ada', date: '2026-11-01' });
  stale.blocks[0].text = 'Changed.';
  fs.writeFileSync(loose, JSON.stringify(stale));
  const s = await call([loose, '--since-approval']);
  assert.equal(s.status, 2);
  assert.match(s.stderr, /no commit in .*loose\.json's git history .* holds it with a matching approval/);
});

test('diff --since-approval takes one file, not stdin, and not with --rev', async () => {
  const { file } = repo();
  for (const args of [[file, file, '--since-approval'], ['-', '--since-approval'], [file, '--since-approval', '--rev', 'HEAD']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--since-approval/);
  }
});
