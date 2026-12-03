// SPDX-License-Identifier: Apache-2.0
// stats --since <ref> gives each doc's words, headings, links and images at a git commit and now,
// docs added and removed, and a total, as text, JSON or a Markdown table.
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
const link = (text, href) => ({ type: 'paragraph', content: [{ type: 'text', value: text, marks: [{ type: 'link', href }] }] });
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), para('Read this first.'), link('See the tides', './tides.json')] };
const TIDES = { title: 'Tides', blocks: [heading('Tides'), para('High water at noon.')] };
const HARBOUR = { title: 'Harbour', blocks: [heading('Harbour'), para('Boats moor here.')] };

let n = 0;
/** A fresh repository with guide.json, tides.json and harbour.json committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  for (const [name, doc] of [['guide.json', GUIDE], ['tides.json', TIDES], ['harbour.json', HARBOUR]]) put(dir, name, doc);
  git('add', '.');
  git('commit', '-q', '-m', 'Add the docs');
  return { dir, git };
}
const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

/** A repository whose second commit adds new.json, grows guide.json by 40 words and deletes tides.json. */
function grown() {
  const { dir, git } = repo();
  put(dir, 'guide.json', { ...GUIDE, blocks: [...GUIDE.blocks, para('tide '.repeat(40).trim())] });
  put(dir, 'new.json', { title: 'New', blocks: [heading('New'), heading('Moorings'), para('Ask at the office.'), { type: 'image', src: 'map.png', alt: 'Map' }] });
  git('rm', '-q', 'tides.json');
  git('add', '.');
  git('commit', '-q', '-m', 'Grow the docs');
  return { dir, git };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--since HEAD~1 lists a doc added, one grown by 40 words and one deleted, with a total, and nothing for an unchanged doc', async () => {
  const { dir } = grown();
  const r = await call(['stats', dir, '--since', 'HEAD~1', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.since, 'HEAD~1');
  const docs = json.docs.map((d) => ({ ...d, file: path.basename(d.file) }));
  assert.deepEqual(docs.map((d) => [d.file, d.status]), [['guide.json', 'changed'], ['new.json', 'added'], ['tides.json', 'removed']]);
  const [guide, added, removed] = docs;
  assert.deepEqual(guide.then, { words: 8, headings: 1, links: 1, images: 0 });
  assert.deepEqual(guide.now, { words: 48, headings: 1, links: 1, images: 0 });
  assert.deepEqual(guide.delta, { words: 40, headings: 0, links: 0, images: 0 });
  assert.equal(added.then, null);
  assert.deepEqual(added.now, { words: 9, headings: 2, links: 0, images: 1 });
  assert.deepEqual(added.delta, added.now);
  assert.equal(removed.now, null);
  assert.deepEqual(removed.delta, { words: -5, headings: -1, links: 0, images: 0 });
  // The total is every doc's, the unchanged harbour.json (4 words) too; words are counted as stats counts them.
  assert.deepEqual(json.total, {
    then: { docs: 3, words: 17, headings: 3, links: 1, images: 0 },
    now: { docs: 3, words: 61, headings: 4, links: 1, images: 1 },
    added: 1,
    removed: 1,
    delta: { docs: 0, words: 44, headings: 1, links: 0, images: 1 },
  });

  const text = await call(['stats', dir, '--since', 'HEAD~1']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split('\n').filter(Boolean).map((l) => l.slice(l.startsWith(dir) ? dir.length + 1 : 0));
  assert.deepEqual(lines, [
    'guide.json: words 8 → 48 (+40), headings 1 → 1, links 1 → 1, images 0 → 0',
    'new.json: added, words 0 → 9 (+9), headings 0 → 2 (+2), links 0 → 0, images 0 → 1 (+1)',
    'tides.json: removed, words 5 → 0 (-5), headings 1 → 0 (-1), links 0 → 0, images 0 → 0',
    'total: 3 → 3 docs (1 added, 1 removed), words 17 → 61 (+44), headings 3 → 4 (+1), links 1 → 1, images 0 → 1 (+1)',
  ]);
  const all = await call(['stats', dir, '--since', 'HEAD~1', '--all']);
  assert.match(all.stdout, /harbour\.json: unchanged, words 4 → 4, headings 1 → 1, links 0 → 0, images 0 → 0\n/);
});

test('--markdown prints a table with a bold Total row', async () => {
  const { dir } = grown();
  const r = await call(['stats', dir, '--since', 'HEAD~1', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split('\n').filter(Boolean);
  assert.equal(rows[0], '| File | Change | Docs | Words | Headings | Links | Images |');
  assert.equal(rows[1], '| --- | --- | ---: | ---: | ---: | ---: | ---: |');
  assert.match(rows[2], /guide\.json \| changed \| {2}\| 8 → 48 \(\+40\) \| 1 → 1 \| 1 → 1 \| 0 → 0 \|$/);
  assert.match(rows[3], /new\.json \| added \| /);
  assert.match(rows[4], /tides\.json \| removed \| /);
  assert.equal(rows[5], '| **Total** | 1 added, 1 removed | 3 → 3 | 17 → 61 (+44) | 3 → 4 (+1) | 1 → 1 | 0 → 1 (+1) |');
  assert.equal(rows.length, 6);
});

test('a doc moved with git mv is compared under its new name, not listed as removed and added', async () => {
  const { dir, git } = repo();
  git('mv', 'guide.json', 'start.json');
  put(dir, 'start.json', { ...GUIDE, blocks: [...GUIDE.blocks, para('One more line.')] });
  const r = await call(['stats', dir, '--since', 'HEAD', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const docs = JSON.parse(r.stdout).docs;
  assert.equal(docs.length, 1, r.stdout);
  assert.equal(path.basename(docs[0].file), 'start.json');
  assert.equal(path.basename(docs[0].was), 'guide.json');
  assert.equal(docs[0].status, 'changed');
  assert.deepEqual(docs[0].delta, { words: 3, headings: 0, links: 0, images: 0 });
  const text = await call(['stats', dir, '--since', 'HEAD']);
  assert.match(text.stdout, /start\.json: renamed from .*guide\.json, words 8 → 11 \(\+3\)/);
  const clean = await call(['stats', path.join(dir, 'harbour.json'), '--since', 'HEAD']);
  assert.equal(clean.stdout, 'no doc changed since HEAD\ntotal: 1 → 1 docs (0 added, 0 removed), words 4 → 4, headings 1 → 1, links 0 → 0, images 0 → 0\n');
});

test('--since outside a git repository or with an unknown ref exits 2; --all alone and --since with --csv are usage errors', async () => {
  const outside = path.join(tmp, 'plain');
  fs.mkdirSync(outside);
  put(outside, 'guide.json', GUIDE);
  const plain = await call(['stats', outside, '--since', 'HEAD']);
  assert.equal(plain.status, 2);
  assert.match(plain.stderr, /not in a git repository/);
  const { dir } = repo();
  const unknown = await call(['stats', dir, '--since', 'no-such-ref']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no such commit/);
  assert.match((await call(['stats', dir, '--all'])).stderr, /--all goes with --since/);
  assert.match((await call(['stats', dir, '--since', 'HEAD', '--csv'])).stderr, /--since cannot be used with --csv/);
});
