// SPDX-License-Identifier: Apache-2.0
// stats --since <ref>: each doc's words, headings, links and images at a git commit and now.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-since-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const doc = (title, text) => ({ title, blocks: [{ type: 'heading', level: 2, text: title }, { type: 'paragraph', text }] });
const put = (dir, name, value) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);

let n = 0;
/** A repository whose first commit holds guide.json (11 words), tides.json, old.json and moved.json; the second adds new.json, grows guide.json by 40 words and deletes old.json. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  put(dir, 'guide.json', doc('Guide', words(10)));
  put(dir, 'tides.json', doc('Tides', 'High water at noon.'));
  // Eight blocks, so git's rename detection does not take new.json for old.json renamed.
  put(dir, 'old.json', { title: 'Old', blocks: [{ type: 'heading', level: 2, text: 'Old' }, ...Array.from({ length: 8 }, () => ({ type: 'paragraph', text: 'Gone soon.' }))] });
  put(dir, 'moved.json', doc('Moved', `${words(20)} kept the same.`));
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  put(dir, 'new.json', doc('New', 'Fresh doc.'));
  put(dir, 'guide.json', doc('Guide', words(50)));
  git('rm', '-q', 'old.json');
  git('add', '.');
  git('commit', '-q', '-m', 'Second');
  return { dir, git };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--since HEAD~1 lists the added, grown and deleted docs with then, now and delta, and a total line; an unchanged doc is left out', async () => {
  const { dir } = repo();
  const r = await call(['stats', dir, '--since', 'HEAD~1']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  assert.ok(lines.some((l) => /guide\.json: words 11 → 51 \(\+40\), headings 1 → 1 \(0\), links 0 → 0 \(0\), images 0 → 0 \(0\)$/.test(l)), r.stdout);
  assert.ok(lines.some((l) => /new\.json: added, words 0 → 3 \(\+3\), headings 0 → 1 \(\+1\)/.test(l)), r.stdout);
  assert.ok(lines.some((l) => /old\.json: removed, words 17 → 0 \(-17\), headings 1 → 0 \(-1\)/.test(l)), r.stdout);
  assert.doesNotMatch(r.stdout, /tides\.json|moved\.json/);
  assert.match(r.stdout, /\ntotal since HEAD~1: 5 docs, 3 changed \(1 added, 1 removed\), words 57 → 83 \(\+26\), headings 4 → 4 \(0\)/);
  const all = await call(['stats', dir, '--since', 'HEAD~1', '--all']);
  assert.match(all.stdout, /tides\.json: words 5 → 5 \(0\)/);

  const json = JSON.parse((await call(['stats', dir, '--since', 'HEAD~1', '--json'])).stdout);
  assert.equal(json.since, 'HEAD~1');
  const guide = json.docs.find((d) => d.file.endsWith('guide.json'));
  assert.deepEqual(guide.delta, { words: 40, headings: 0, links: 0, images: 0 });
  assert.equal(guide.then.words, 11);
  assert.equal(json.docs.find((d) => d.file.endsWith('new.json')).then, null);
  assert.equal(json.docs.find((d) => d.file.endsWith('old.json')).now, null);
  assert.deepEqual([json.total.changed, json.total.added, json.total.removed], [3, 1, 1]);
});

test('--markdown prints a table with a bold total row', async () => {
  const { dir } = repo();
  const r = await call(['stats', dir, '--since', 'HEAD~1', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\| File \| Change \| Words \| Headings \| Links \| Images \|\n\| --- \| --- \| ---: \| ---: \| ---: \| ---: \|\n/);
  assert.match(r.stdout, /guide\.json \| changed \| 11 → 51 \(\+40\) \| 1 → 1 \(0\) \|/);
  assert.match(r.stdout, /\n\| \*\*Total\*\* \| 5 docs, 3 changed \(1 added, 1 removed\) \| 57 → 83 \(\+26\) \|/);
});

test('a git mv\'d doc is compared under its new name, not as one removed and one added', async () => {
  const { dir, git } = repo();
  git('mv', 'moved.json', 'renamed.json');
  put(dir, 'renamed.json', doc('Moved', `${words(20)} kept the same, and two more.`));
  git('add', '.');
  git('commit', '-q', '-m', 'Rename');
  const r = await call(['stats', dir, '--since', 'HEAD~1']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /renamed\.json: words 24 → 27 \(\+3\)/);
  assert.doesNotMatch(r.stdout, /moved\.json|: added|: removed/);
});

test('--since outside git, with a ref that is no commit, or with --csv is an error; --all needs --since', async () => {
  const { dir } = repo();
  const bad = await call(['stats', dir, '--since', 'no-such-ref']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no such commit/);
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside);
  put(outside, 'a.json', doc('A', 'Text.'));
  assert.match((await call(['stats', outside, '--since', 'HEAD'])).stderr, /not in a git repository/);
  assert.equal((await call(['stats', dir, '--since', 'HEAD', '--csv'])).status, 2);
  assert.equal((await call(['stats', dir, '--all'])).status, 2);
});
