// SPDX-License-Identifier: Apache-2.0
// stats --by folder sums the docs per folder at --depth N under the folder given: text, JSON and a
// Markdown table, and with --since each folder's then, now and delta.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-by-folder-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git --since spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (text) => ({ type: 'paragraph', text });
const words = (n, from = 0) => Array.from({ length: n }, (_, i) => `word${from + i}`).join(' ');
const doc = (n, ...more) => ({ title: 'Doc', blocks: [...more, para(words(n))] });
// guides: 10 + 20 + 30 words; reference: 5 words and a one-word heading, and 100 words a folder deeper.
const TREE = {
  'guides/start.json': doc(10),
  'guides/tides.json': doc(20),
  'guides/boats.json': doc(30),
  'reference/keys.json': doc(5, { type: 'heading', level: 2, text: 'Keys' }),
  'reference/api/calls.json': doc(100),
};

let n = 0;
function tree() {
  const root = path.join(tmp, `docs-${n++}`);
  for (const [name, d] of Object.entries(TREE)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), `${JSON.stringify(d, null, 2)}\n`);
  }
  return root;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['stats', ...args], io);
  return r;
}

const row = (folder, docs, w, headings = 0) => ({ folder, docs, words: w, headings, links: 0, images: 0, minutes: 1 });

test('at depth 1 a folder per area, most words first, then the total line', async () => {
  const root = tree();
  const r = await call([root, '--by', 'folder']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${path.join(root, 'reference')}: 2 docs, 106 words, 1 heading, 0 links, 0 images, 1 min read\n` +
      `${path.join(root, 'guides')}: 3 docs, 60 words, 0 headings, 0 links, 0 images, 1 min read\n` +
      'total: 5 docs, 166 words, 1 heading, 0 links, 0 images, 1 min read\n',
  );
});

test('--depth 2 splits a subfolder out; a doc nearer the top stays in its own folder', async () => {
  const root = tree();
  const r = await call([root, '--by', 'folder', '--depth', '2', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.by, 'folder');
  assert.equal(out.depth, 2);
  assert.deepEqual(out.folders, [row(path.join(root, 'reference', 'api'), 1, 100), row(path.join(root, 'guides'), 3, 60), row(path.join(root, 'reference'), 1, 6, 1)]);
  assert.equal(out.total.docs, 5);
  assert.equal(out.total.words, 166);
});

test('--json and --markdown give the same rows as the text', async () => {
  const root = tree();
  const json = JSON.parse((await call([root, '--by', 'folder', '--json'])).stdout);
  assert.deepEqual(json.folders, [row(path.join(root, 'reference'), 2, 106, 1), row(path.join(root, 'guides'), 3, 60)]);
  assert.equal(json.depth, 1);
  const md = await call([root, '--by', 'folder', '--markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.equal(
    md.stdout,
    '| Folder | Docs | Words | Headings | Links | Images | Minutes |\n' +
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n' +
      `| ${path.join(root, 'reference')} | 2 | 106 | 1 | 0 | 0 | 1 |\n` +
      `| ${path.join(root, 'guides')} | 3 | 60 | 0 | 0 | 0 | 1 |\n` +
      '| **Total** | 5 | 166 | 1 | 0 | 0 | 1 |\n',
  );
});

test('with --since HEAD each folder has then, now and delta, a removed doc counted then only', async () => {
  const root = tree();
  const git = (...args) => execFileSync('git', ['-C', root, ...args]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  fs.writeFileSync(path.join(root, 'guides/start.json'), JSON.stringify(doc(50)));
  fs.unlinkSync(path.join(root, 'reference/keys.json'));
  const r = await call([root, '--by', 'folder', '--since', 'HEAD', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.since, 'HEAD');
  const side = (docs, w, headings = 0) => ({ docs, words: w, headings, links: 0, images: 0 });
  assert.deepEqual(out.folders, [
    { folder: path.join(root, 'guides'), then: side(3, 60), now: side(3, 100), delta: side(0, 40) },
    { folder: path.join(root, 'reference'), then: side(2, 106, 1), now: side(1, 100), delta: side(-1, -6, -1) },
  ]);
  assert.deepEqual(out.total.delta, side(-1, 34, -1));
  const text = await call([root, '--by', 'folder', '--since', 'HEAD']);
  assert.equal(text.stdout.split('\n')[0], `${path.join(root, 'guides')}: docs 3 → 3 (0), words 60 → 100 (+40), headings 0 → 0 (0), links 0 → 0 (0), images 0 → 0 (0)`);
  const md = await call([root, '--by', 'folder', '--since', 'HEAD', '--markdown']);
  assert.match(md.stdout, /^\| Folder \| Docs \| Words \| Headings \| Links \| Images \|\n/);
  assert.ok(md.stdout.endsWith('| **Total** | 5 → 4 (-1) | 166 → 200 (+34) | 1 → 0 (-1) | 0 → 0 (0) | 0 → 0 (0) |\n'), md.stdout);
});

test('a wrong --by, --depth alone, or --by with a flag it cannot take is a usage error', async () => {
  const root = tree();
  for (const args of [['--by', 'file'], ['--depth', '2'], ['--by', 'folder', '--csv'], ['--by', 'folder', '--top', '2'], ['--by', 'folder', '--authors'], ['--by', 'folder', '--depth', '0']]) {
    const r = await call([root, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});
