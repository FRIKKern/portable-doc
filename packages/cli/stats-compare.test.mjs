// SPDX-License-Identifier: Apache-2.0
// stats --compare <ref>: the docs' totals at a git commit and now, with the change and its percent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { stats } from './doc-stats.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-compare-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const heading = (value) => ({ type: 'heading', level: 2, content: [text(value)] });
const A = { title: 'Alpha', blocks: [heading('Start'), para('one two three')] };
const B = { title: 'Beta', blocks: [heading('Tides'), para('high water at noon today')] };
const C = { title: 'Gamma', blocks: [para('the guide in short')] };
const D = { title: 'Delta', blocks: [heading('Moorings'), para('ropes and fenders')] };
const A2 = { ...A, blocks: [...A.blocks, heading('More'), para('four five six seven eight')] };
const words = (...list) => list.reduce((n, d) => n + stats(d).words, 0);

// At tag v1: docs/a, docs/b and docs/guides/c. Now a has grown and docs/guides/d is new (not committed yet).
const dir = path.join(tmp, 'repo');
const docs = path.join(dir, 'docs');
fs.mkdirSync(path.join(docs, 'guides'), { recursive: true });
const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
const put = (name, doc) => fs.writeFileSync(path.join(docs, name), `${JSON.stringify(doc, null, 2)}\n`);
git('init', '-q');
put('a.json', A);
put('b.json', B);
put('guides/c.json', C);
git('add', '-A');
git('commit', '-q', '-m', 'three docs');
git('tag', 'v1');
put('a.json', A2);
put('guides/d.json', D);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const side = (n, w, sections, minutes = 1) => ({ docs: n, words: w, minutes, sections, images: 0, links: 0 });
const BEFORE = side(3, words(A, B, C), 2);
const AFTER = side(4, words(A2, B, C, D), 4);
const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - b[k]]));

test('--compare v1 puts docs 3 and 4 side by side, with the word change and its percent', async () => {
  const r = await call(['stats', docs, '--compare', 'v1']);
  assert.equal(r.status, 0, r.stderr);
  const grown = AFTER.words - BEFORE.words;
  assert.match(r.stdout, /^docs since v1:$/m);
  assert.match(r.stdout, /^\s+Before\s+After\s+Change\s+Percent$/m);
  assert.match(r.stdout, /^docs\s+3\s+4\s+\+1\s+\+33%$/m);
  assert.match(r.stdout, new RegExp(`^words\\s+${BEFORE.words}\\s+${AFTER.words}\\s+\\+${grown}\\s+\\+${Math.round((grown / BEFORE.words) * 100)}%$`, 'm'));
  assert.match(r.stdout, /^sections\s+2\s+4\s+\+2\s+\+100%$/m);
  assert.match(r.stdout, /^images\s+0\s+0\s+0\s+0%$/m);
});

test('--json gives { before, after, diff }', async () => {
  const r = await call(['stats', docs, '--compare', 'v1', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { before: BEFORE, after: AFTER, diff: minus(AFTER, BEFORE) });
});

test('--by folder splits the totals by folder, then the total', async () => {
  const r = await call(['stats', docs, '--compare', 'v1', '--by', 'folder', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const top = { before: side(2, words(A, B), 2), after: side(2, words(A2, B), 3) };
  const guides = { before: side(1, words(C), 0), after: side(2, words(C, D), 1) };
  assert.deepEqual(out.folders, [
    { folder: docs, ...top, diff: minus(top.after, top.before) },
    { folder: path.join(docs, 'guides'), ...guides, diff: minus(guides.after, guides.before) },
  ]);
  assert.deepEqual(out.after, AFTER);
  const t = await call(['stats', docs, '--compare', 'v1', '--by', 'folder']);
  assert.equal(t.status, 0, t.stderr);
  assert.match(t.stdout, new RegExp(`^${path.join(docs, 'guides').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\n.*\\ndocs\\s+1\\s+2\\s+\\+1\\s+\\+100%$`, 'm'));
  assert.match(t.stdout, /^total since v1:$/m);
});

test('outside git, a bad ref and a usage clash exit 2', async () => {
  const outside = path.join(tmp, 'loose');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'a.json'), JSON.stringify(A));
  let r = await call(['stats', outside, '--compare', 'v1']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository, so --compare has no commit to read/);
  r = await call(['stats', docs, '--compare', 'nope']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--compare nope: no such commit/);
  r = await call(['stats', docs, '--compare', 'v1', '--csv']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--compare cannot be used with --csv/);
});

test('a ../ path out of the repository and a link out of the folder are refused', async () => {
  const r = await call(['stats', docs, path.join(docs, '..', '..', 'loose2'), '--compare', 'v1']);
  assert.equal(r.status, 2);
  fs.mkdirSync(path.join(tmp, 'loose2'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'loose2', 'a.json'), JSON.stringify(A));
  const up = await call(['stats', docs, path.join(docs, '..', '..', 'loose2'), '--compare', 'v1']);
  assert.equal(up.status, 2);
  assert.match(up.stderr, /loose2 is outside the git repository/);
  const secret = path.join(tmp, 'secret.json');
  fs.writeFileSync(secret, JSON.stringify({ blocks: [para('not for the count')] }));
  const link = path.join(docs, 'leak.json');
  fs.symlinkSync(secret, link);
  try {
    const leak = await call(['stats', docs, '--compare', 'v1', '--json']);
    assert.equal(leak.status, 2);
    assert.match(leak.stderr, /leak\.json leads outside/);
    assert.deepEqual(JSON.parse(leak.stdout).after, AFTER);
  } finally {
    fs.unlinkSync(link);
  }
});
