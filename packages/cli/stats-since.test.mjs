// SPDX-License-Identifier: Apache-2.0
// stats --since <ref> lists each changed doc's words, headings, links and images then and now, with a total.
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

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (text) => ({ type: 'paragraph', text });
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), para('Read this first.')] };
const TIDES = { title: 'Tides', blocks: [heading('Tides'), para('High water at noon.')] };
const OLD = { title: 'Old', blocks: [heading('Old'), para('Gone soon.')] };
// A long title (stats counts blocks only), unlike old.json, so git's rename detection does not pair the two.
const NEW = { title: `New ${'z'.repeat(600)}`, blocks: [heading('New'), para('Fresh.')] };
const KEEP = { title: 'Keep', blocks: [para('Stays the same.')] };

const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
let n = 0;
/** A repository whose last commit added new.json, grew guide.json by 40 words and deleted old.json. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  for (const [name, doc] of [['guide.json', GUIDE], ['tides.json', TIDES], ['old.json', OLD], ['keep.json', KEEP]]) put(dir, name, doc);
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  put(dir, 'guide.json', { ...GUIDE, blocks: [...GUIDE.blocks, para(words(40))] });
  put(dir, 'new.json', NEW);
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
const base = (f) => path.basename(f);

test('--since lists an added, a grown and a deleted doc then and now, a total line and nothing for an unchanged doc', async () => {
  const { dir } = repo();
  const r = await call(['stats', dir, '--since', 'HEAD~1']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 4, r.stdout);
  assert.match(r.stdout, /guide\.json: words 4 → 44 \(\+40\), headings 1 → 1 \(0\), links 0 → 0 \(0\), images 0 → 0 \(0\)\n/);
  assert.match(r.stdout, /new\.json: added, words 0 → 2 \(\+2\), headings 0 → 1 \(\+1\)/);
  assert.match(r.stdout, /old\.json: removed, words 3 → 0 \(-3\), headings 1 → 0 \(-1\)/);
  assert.match(lines.at(-1), /^total: 4 → 4 docs, words \d+ → \d+ \(\+39\), headings 3 → 3 \(0\)/);
  assert.doesNotMatch(r.stdout, /keep|tides/);

  const json = JSON.parse((await call(['stats', dir, '--since', 'HEAD~1', '--json'])).stdout);
  assert.equal(json.since, 'HEAD~1');
  const guide = json.docs.find((d) => base(d.file) === 'guide.json');
  assert.deepEqual([guide.then.words, guide.now.words, guide.delta.words], [4, 44, 40]);
  assert.equal(json.docs.find((d) => base(d.file) === 'new.json').then, null);
  assert.equal(json.docs.find((d) => base(d.file) === 'old.json').now, null);
  assert.deepEqual(json.total.delta, { docs: 0, words: 39, headings: 0, links: 0, images: 0 });

  const all = await call(['stats', dir, '--since', 'HEAD~1', '--all']);
  assert.match(all.stdout, /keep\.json: words 3 → 3 \(0\)/);
});

test('--markdown prints a table with a bold Total row', async () => {
  const { dir } = repo();
  const r = await call(['stats', dir, '--since', 'HEAD~1', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.trimEnd().split('\n');
  assert.equal(rows[0], '| File | Change | Words | Headings | Links | Images |');
  assert.equal(rows[1], '| --- | --- | ---: | ---: | ---: | ---: |');
  assert.ok(rows.some((row) => /guide\.json \|  \| 4 → 44 \(\+40\) \|/.test(row)), r.stdout);
  assert.ok(rows.some((row) => /old\.json \| removed \|/.test(row)), r.stdout);
  assert.match(rows.at(-1), /^\| \*\*Total\*\* \| 4 → 4 docs \|/);
  assert.equal(rows.length, 6);
});

test('a doc moved with git mv is compared under its new name', async () => {
  const { dir, git } = repo();
  git('mv', 'tides.json', 'water.json');
  const r = await call(['stats', dir, '--since', 'HEAD', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const [doc, ...rest] = JSON.parse(r.stdout).docs;
  assert.deepEqual(rest, []);
  assert.deepEqual([base(doc.file), base(doc.was), doc.delta.words], ['water.json', 'tides.json', 0]);
  assert.match((await call(['stats', dir, '--since', 'HEAD'])).stdout, /water\.json: renamed from .*tides\.json, words 5 → 5 \(0\)/);
});

test('--since refuses stdin, a bad ref and other views; --all needs --since', async () => {
  const { dir } = repo();
  assert.equal((await call(['stats', dir, '--since', 'nope'])).status, 2);
  assert.equal((await call(['stats', '--since', 'HEAD'])).status, 2);
  assert.equal((await call(['stats', dir, '--since', 'HEAD', '--csv'])).status, 2);
  assert.equal((await call(['stats', dir, '--all'])).status, 2);
});
