// SPDX-License-Identifier: Apache-2.0
// stats --since <ref> lists each doc's words, headings, links and images at a git commit and now,
// with the difference and a total line, as text, JSON or a Markdown table for release notes.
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
const linked = (href, words) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: words }] }] });
const FORTY = Array.from({ length: 40 }, (_, i) => `tide${i}`).join(' ');
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), para('Read this first.'), linked('./tides.json', 'the tides')] };
const TIDES = { title: 'Tides', blocks: [heading('Tides'), para('High water at noon.')] };
const OLD = { title: 'Old', blocks: [heading('Old'), para('Gone soon.'), { type: 'image', src: 'boat.png', alt: 'A boat' }] };
// Words are counted in the plain text, which shows a link's href and an image's alt and src too.
const STILL = { title: 'Still', blocks: [para('Nothing moves here.')] };

let n = 0;
/** A fresh repository with the four docs committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  for (const [name, doc] of Object.entries({ 'guide.json': GUIDE, 'tides.json': TIDES, 'old.json': OLD, 'still.json': STILL })) put(dir, name, doc);
  git('add', '.');
  git('commit', '-q', '-m', 'Add the docs');
  return { dir, git };
}
const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** A second commit: a doc added, tides.json 40 words longer, old.json deleted, the rest unchanged. */
function released() {
  const { dir, git } = repo();
  put(dir, 'new.json', { title: 'New', blocks: [heading('New'), para('Fresh words here.')] });
  put(dir, 'tides.json', { ...TIDES, blocks: [...TIDES.blocks, para(FORTY)] });
  git('rm', '-q', 'old.json');
  git('add', '.');
  git('commit', '-q', '-m', 'Grow the docs');
  return { dir, git };
}

test('--since HEAD~1 lists an added, a grown and a deleted doc then and now, with a total line and nothing for an unchanged one', async () => {
  const { dir } = released();
  const r = await call(['stats', dir, '--since', 'HEAD~1']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n').filter(Boolean);
  assert.equal(lines.length, 4, r.stdout);
  assert.match(r.stdout, /new\.json \(added\): words 0 → 4 \(\+4\), headings 0 → 1 \(\+1\), links 0 → 0 \(0\), images 0 → 0 \(0\)\n/);
  assert.match(r.stdout, /old\.json \(deleted\): words 7 → 0 \(-7\), headings 1 → 0 \(-1\), links 0 → 0 \(0\), images 1 → 0 \(-1\)\n/);
  assert.match(r.stdout, /tides\.json \(changed\): words 5 → 45 \(\+40\), headings 1 → 1 \(0\), links 0 → 0 \(0\), images 0 → 0 \(0\)\n/);
  assert.match(lines[3], /^total since HEAD~1: 4 → 4 docs \(0\), words 22 → 59 \(\+37\), headings 3 → 3 \(0\), links 1 → 1 \(0\), images 1 → 0 \(-1\); 2 unchanged left out$/);
  assert.doesNotMatch(r.stdout, /still\.json|guide\.json/);

  const all = await call(['stats', dir, '--since', 'HEAD~1', '--all']);
  assert.match(all.stdout, /still\.json \(unchanged\): words 3 → 3 \(0\)/);
  assert.match(all.stdout, /guide\.json/);

  const json = JSON.parse((await call(['stats', dir, '--since', 'HEAD~1', '--json'])).stdout);
  assert.equal(json.since, 'HEAD~1');
  assert.deepEqual(json.docs.map((d) => ({ ...d, file: path.basename(d.file) })), [
    { file: 'new.json', then: null, now: { words: 4, headings: 1, links: 0, images: 0 }, delta: { words: 4, headings: 1, links: 0, images: 0 } },
    { file: 'old.json', then: { words: 7, headings: 1, links: 0, images: 1 }, now: null, delta: { words: -7, headings: -1, links: 0, images: -1 } },
    { file: 'tides.json', then: { words: 5, headings: 1, links: 0, images: 0 }, now: { words: 45, headings: 1, links: 0, images: 0 }, delta: { words: 40, headings: 0, links: 0, images: 0 } },
  ]);
  assert.deepEqual(json.total.delta, { docs: 0, words: 37, headings: 0, links: 0, images: -1 });
});

test('--markdown prints a table with a bold Total row', async () => {
  const { dir } = released();
  const r = await call(['stats', dir, '--since', 'HEAD~1', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split('\n').filter(Boolean);
  assert.equal(rows[0], '| File | Change | Words | Headings | Links | Images |');
  assert.equal(rows[1], '| --- | --- | ---: | ---: | ---: | ---: |');
  assert.match(rows[4], /tides\.json \| changed \| 5 → 45 \(\+40\) \| 1 → 1 \(0\) \| 0 → 0 \(0\) \| 0 → 0 \(0\) \|$/);
  assert.equal(rows[5], '| **Total** | 4 → 4 docs | 22 → 59 (+37) | 3 → 3 (0) | 1 → 1 (0) | 1 → 0 (-1) |');
  assert.equal(rows.length, 6);
});

test('a doc moved with git mv is compared under its new name, not as one deleted and one added', async () => {
  const { dir, git } = repo();
  git('mv', 'guide.json', 'start.json');
  put(dir, 'start.json', { ...GUIDE, blocks: [...GUIDE.blocks, linked('./still.json', 'still')] });
  const json = JSON.parse((await call(['stats', dir, '--since', 'HEAD', '--json'])).stdout);
  assert.deepEqual(json.docs.map((d) => ({ ...d, file: path.basename(d.file) })), [
    { file: 'start.json', then: { words: 7, headings: 1, links: 1, images: 0 }, now: { words: 9, headings: 1, links: 2, images: 0 }, delta: { words: 2, headings: 0, links: 1, images: 0 } },
  ]);
});

test('--since needs files and a commit, and does not mix with the per-doc flags', async () => {
  const { dir } = repo();
  for (const args of [['--since', 'HEAD', '--csv'], ['--since', 'HEAD', '--top', '2'], ['--all']]) {
    const r = await call(['stats', dir, ...args]);
    assert.equal(r.status, 2, args.join(' '));
  }
  assert.equal((await call(['stats', '--since', 'HEAD'])).status, 2);
  const bad = await call(['stats', dir, '--since', 'no-such-ref']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no such commit/);
});
