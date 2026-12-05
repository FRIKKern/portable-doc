// SPDX-License-Identifier: Apache-2.0
// diff <file> --since-approval compares a doc with the newest commit whose meta.approval matches its text.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { approved } from './approval.js';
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
// Enough unchanged text that git pairs a renamed file with its old path.
const filler = Array.from({ length: 8 }, (_, i) => p(`f${i}`, `Filler paragraph number ${i} stays exactly as it was written.`));
const by = { by: 'Reviewer', date: '2026-01-01' };
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = (name, doc, message) => {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
}

/** guide.json: drafted at 1, approved at 2, edited at 3 and 4 (the approval left as it was, so stale). */
function approvedThenEdited() {
  const { dir, commit } = repo();
  commit('guide.json', { blocks: [p('a', 'A first draft.'), p('b', 'The quick brown fox.'), ...filler] }, 'one');
  const signed = approved({ blocks: [p('a', 'The approved intro.'), p('b', 'The quick brown fox.'), ...filler] }, by);
  const two = commit('guide.json', signed, 'two');
  commit('guide.json', { ...signed, blocks: [p('a', 'The approved intro.'), p('b', 'The quick red fox.'), ...filler] }, 'three');
  commit('guide.json', { ...signed, blocks: [p('a', 'The approved intro.'), p('b', 'The quick red fox.'), ...filler, p('c', 'A new ending.')] }, 'four');
  return { dir, file: path.join(dir, 'guide.json'), two };
}

test('diff --since-approval shows only the changes since the approved commit', async () => {
  const { file, two } = approvedThenEdited();
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines[0].startsWith(`${file}@${two.slice(0, 7)} → ${file}: `), lines[0]);
  // The draft's intro (commit 1) is not a change: the old side is the approved commit 2.
  assert.deepEqual(lines.slice(1), ['~ paragraph b: text: The quick [-brown-]{+red+} fox.', '+ paragraph c at [10]']);
  const stat = await call([file, '--since-approval', '--stat', '--ignore-ids']);
  assert.deepEqual([stat.status, stat.stdout], [1, '1 added, 1 changed\n']);
});

test('diff --since-approval --markdown gives a review comment', async () => {
  const { file, two } = approvedThenEdited();
  const r = await call([file, '--since-approval', '--markdown']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines[0].includes(`@${two.slice(0, 7)} → `), lines[0]);
  assert.deepEqual(lines.slice(2), ['- **changed** paragraph b: text: The quick ~~brown~~**red** fox\\.', '- **added** paragraph c at [10]']);
});

test('diff --since-approval on a doc never approved, or with no matching commit, exits 2 saying why', async () => {
  const { dir, commit } = repo();
  commit('plain.json', { blocks: [p('a', 'Never approved.')] }, 'one');
  const plain = await call([path.join(dir, 'plain.json'), '--since-approval']);
  assert.equal(plain.status, 2);
  assert.match(plain.stderr, /no approval in this doc/);
  const forged = { blocks: [p('a', 'Text.')], meta: { approval: { ...by, hash: '0'.repeat(64) } } };
  commit('forged.json', forged, 'two');
  const none = await call([path.join(dir, 'forged.json'), '--since-approval']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no commit in this file's history/);
  for (const args of [[path.join(dir, 'plain.json'), '--since-approval', '--rev', 'HEAD'], ['-', '--since-approval'], [path.join(dir, 'plain.json'), path.join(dir, 'forged.json'), '--since-approval']]) {
    assert.equal((await call(args)).status, 2, args.join(' '));
  }
});

test('diff --since-approval follows the file across a rename', async () => {
  const { dir, git, commit } = repo();
  const signed = approved({ blocks: [p('a', 'Approved under its old name.'), ...filler] }, by);
  const two = commit('old.json', signed, 'approved');
  // Renamed and edited in one commit, so the approved text is only under the old path.
  git('mv', 'old.json', 'new.json');
  commit('new.json', { ...signed, blocks: [p('a', 'Edited under its new name.'), ...filler] }, 'renamed and edited');
  const file = path.join(dir, 'new.json');
  const r = await call([file, '--since-approval']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines[0].startsWith(`${file}@${two.slice(0, 7)} → ${file}: `), lines[0]);
  assert.deepEqual(lines.slice(1), ['~ paragraph a: text: [-Approved-]{+Edited+} under its [-old-]{+new+} name.']);
});
