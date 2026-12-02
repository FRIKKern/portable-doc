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

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
const doc = (title, n) => ({ title, blocks: [{ type: 'heading', level: 2, text: title }, { type: 'paragraph', text: words(n) }] });
const put = (dir, name, d) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(d, null, 2)}\n`);

let n = 0;
/** A repository whose first commit holds grow, gone and same, and whose second grows grow by 40 words, adds fresh and deletes gone. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  put(dir, 'grow.json', doc('Grow', 10));
  put(dir, 'gone.json', doc('Gone', 5));
  put(dir, 'same.json', doc('Same', 3));
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  put(dir, 'grow.json', doc('Grow', 50));
  put(dir, 'fresh.json', doc('Fresh', 7));
  git('rm', '-q', 'gone.json');
  git('add', '.');
  git('commit', '-q', '-m', 'Second');
  return { dir, git };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const cwd = process.cwd();
  process.chdir(args.dir);
  try {
    r.status = await main(args.argv, io);
  } finally {
    process.chdir(cwd);
  }
  return r;
}

test('--since lists an added, a grown and a removed doc then and now, a total line and nothing for an unchanged one', async () => {
  const { dir } = repo();
  const r = await call({ dir, argv: ['stats', '.', '--since', 'HEAD~1'] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^fresh\.json \(added\): words 0 → 8 \(\+8\), headings 0 → 1 \(\+1\), links 0 → 0 \(0\), images 0 → 0 \(0\)$/m);
  assert.match(r.stdout, /^grow\.json: words 11 → 51 \(\+40\), headings 1 → 1 \(0\), links 0 → 0 \(0\), images 0 → 0 \(0\)$/m);
  assert.match(r.stdout, /^gone\.json \(removed\): words 6 → 0 \(-6\), headings 1 → 0 \(-1\),/m);
  assert.match(r.stdout, /^total: 3 → 3 docs \(1 added, 1 removed\): words 21 → 63 \(\+42\), headings 3 → 3 \(0\),/m);
  assert.doesNotMatch(r.stdout, /same\.json/);
  assert.match((await call({ dir, argv: ['stats', '.', '--since', 'HEAD~1', '--all'] })).stdout, /^same\.json: words 4 → 4 \(0\)/m);

  const json = JSON.parse((await call({ dir, argv: ['stats', '.', '--since', 'HEAD~1', '--json'] })).stdout);
  const grow = json.docs.find((d) => d.file === 'grow.json');
  assert.deepEqual(grow, { file: 'grow.json', then: { words: 11, headings: 1, links: 0, images: 0 }, now: { words: 51, headings: 1, links: 0, images: 0 }, delta: { words: 40, headings: 0, links: 0, images: 0 } });
  assert.equal(json.docs.find((d) => d.file === 'fresh.json').then, null);
  assert.equal(json.docs.find((d) => d.file === 'gone.json').now, null);
  assert.deepEqual([json.total.added, json.total.removed, json.total.delta.words], [1, 1, 42]);
});

test('--markdown prints a table with a bold total row', async () => {
  const { dir } = repo();
  const r = await call({ dir, argv: ['stats', '.', '--since', 'HEAD~1', '--markdown'] });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], '| File | Change | Words | Headings | Links | Images |');
  assert.equal(lines[1], '| --- | --- | ---: | ---: | ---: | ---: |');
  assert.ok(lines.includes('| grow.json | changed | 11 → 51 (+40) | 1 → 1 (0) | 0 → 0 (0) | 0 → 0 (0) |'), r.stdout);
  assert.ok(lines.includes('| fresh.json | added | 0 → 8 (+8) | 0 → 1 (+1) | 0 → 0 (0) | 0 → 0 (0) |'), r.stdout);
  assert.equal(lines.at(-1), '| **Total** | 1 added, 1 removed | 21 → 63 (+42) | 3 → 3 (0) | 0 → 0 (0) | 0 → 0 (0) |');
});

test('a doc moved with git mv is compared under its new name', async () => {
  const { dir, git } = repo();
  git('mv', 'grow.json', 'big.json');
  put(dir, 'big.json', doc('Grow', 52));
  const r = await call({ dir, argv: ['stats', '.', '--since', 'HEAD', '--json'] });
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout);
  const big = json.docs.find((d) => d.file === 'big.json');
  assert.deepEqual([big.from, big.then.words, big.now.words, big.delta.words], ['grow.json', 51, 53, 2]);
  assert.equal(json.docs.some((d) => d.file === 'grow.json'), false);
  assert.match((await call({ dir, argv: ['stats', '.', '--since', 'HEAD'] })).stdout, /^big\.json \(renamed from grow\.json\): words 51 → 53 \(\+2\)/m);
});

test('--since refuses flags it does not go with, a bad ref, and --all alone', async () => {
  const { dir } = repo();
  assert.equal((await call({ dir, argv: ['stats', '.', '--since', 'HEAD~1', '--csv'] })).status, 2);
  assert.equal((await call({ dir, argv: ['stats', '.', '--all'] })).status, 2);
  const bad = await call({ dir, argv: ['stats', '.', '--since', 'no-such-ref'] });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no such commit/);
});
