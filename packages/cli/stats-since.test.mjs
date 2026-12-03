// SPDX-License-Identifier: Apache-2.0
// stats --since <ref> says how much each doc grew since a git commit: words, headings, links and images then and now.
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

const words = (n, w = 'word') => Array.from({ length: n }, () => w).join(' ');
const doc = (title, ...texts) => ({ title, blocks: [{ type: 'heading', level: 2, text: title }, ...texts.map((text) => ({ type: 'paragraph', text }))] });
// One line each, so git's rename detection sees no shared lines between the deleted and the added doc.
const put = (dir, name, d) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(d)}\n`);

let n = 0;
/** A repository with grow.json (11 words), gone.json (6), same.json (6) and moved.json (11) committed, then the change made and committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  put(dir, 'grow.json', doc('Grow', words(10)));
  put(dir, 'gone.json', doc('Gone', words(5, 'gone')));
  put(dir, 'same.json', doc('Same', words(5, 'same')));
  put(dir, 'moved.json', doc('Moved', words(10, 'moved')));
  git('add', '.');
  git('commit', '-q', '-m', 'Add the docs');
  put(dir, 'grow.json', doc('Grow', words(10), words(40, 'more')));
  put(dir, 'new.json', doc('New', words(7, 'new')));
  git('rm', '-q', 'gone.json');
  git('mv', 'moved.json', 'renamed.json');
  git('add', '.');
  git('commit', '-q', '-m', 'Grow, add, delete and rename');
  return dir;
}

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(was);
  }
  return r;
}

test('stats --since lists the added, grown and deleted docs then and now with a total, not an unchanged or renamed one', async () => {
  const dir = repo();
  const r = await call(['stats', '.', '--since', 'HEAD~1'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    'gone.json (removed): words 6 → 0 (-6), headings 1 → 0 (-1), links 0 → 0 (0), images 0 → 0 (0)\n' +
      'grow.json: words 11 → 51 (+40), headings 1 → 1 (0), links 0 → 0 (0), images 0 → 0 (0)\n' +
      'new.json (added): words 0 → 8 (+8), headings 0 → 1 (+1), links 0 → 0 (0), images 0 → 0 (0)\n' +
      'total since HEAD~1, 4 → 4 docs, 3 changed (1 added, 1 removed): words 34 → 76 (+42), headings 4 → 4 (0), links 0 → 0 (0), images 0 → 0 (0)\n',
  );
});

test('--json gives { file, then, now, delta } rows and a total; --all keeps the unchanged doc and the renamed one under its new name', async () => {
  const dir = repo();
  const r = await call(['stats', '.', '--since', 'HEAD~1', '--json', '--all'], dir);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.since, 'HEAD~1');
  const by = Object.fromEntries(out.docs.map((d) => [d.file, d]));
  assert.deepEqual(Object.keys(by).sort(), ['gone.json', 'grow.json', 'new.json', 'renamed.json', 'same.json']);
  assert.deepEqual(by['grow.json'], { file: 'grow.json', then: { words: 11, headings: 1, links: 0, images: 0 }, now: { words: 51, headings: 1, links: 0, images: 0 }, delta: { words: 40, headings: 0, links: 0, images: 0 } });
  assert.equal(by['new.json'].then, null);
  assert.equal(by['gone.json'].now, null);
  assert.deepEqual(by['renamed.json'].then, by['renamed.json'].now, 'a git mv compares the doc under its new name, not as added');
  assert.deepEqual(by['same.json'].delta, { words: 0, headings: 0, links: 0, images: 0 });
  assert.deepEqual(out.total, { docs: { then: 4, now: 4 }, changed: 3, added: 1, removed: 1, then: { words: 34, headings: 4, links: 0, images: 0 }, now: { words: 76, headings: 4, links: 0, images: 0 }, delta: { words: 42, headings: 0, links: 0, images: 0 } });
});

test('--markdown prints a table with a bold Total row', async () => {
  const dir = repo();
  const r = await call(['stats', '.', '--since', 'HEAD~1', '--markdown'], dir);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.trimEnd().split('\n');
  assert.equal(rows[0], '| File | Words | Headings | Links | Images |');
  assert.equal(rows[1], '| --- | ---: | ---: | ---: | ---: |');
  assert.ok(rows.includes('| grow.json | 11 → 51 (+40) | 1 → 1 (0) | 0 → 0 (0) | 0 → 0 (0) |'), r.stdout);
  assert.match(rows.at(-1), /^\| \*\*Total\*\* \(4 → 4 docs, 3 changed \(1 added, 1 removed\)\) \| 34 → 76 \(\+42\) \|/);
  assert.equal(rows.length, 6);
  assert.doesNotMatch(r.stdout, /same\.json|renamed\.json/);
});

test('--since outside its pairs, a bad ref and --all alone are refused', async () => {
  const dir = repo();
  assert.equal((await call(['stats', '.', '--since', 'HEAD~1', '--csv'], dir)).status, 2);
  assert.equal((await call(['stats', '.', '--all'], dir)).status, 2);
  const bad = await call(['stats', '.', '--since', 'no-such-ref'], dir);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no such commit/);
});
