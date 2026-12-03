// SPDX-License-Identifier: Apache-2.0
// stats --by folder sums each folder's docs, words, headings, links, images and minutes at a depth, then a total.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-by-folder-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git --since and --authors spawn: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
// A doc of `n` + 1 words: a one-word heading and a paragraph of n; each doc a different title, so git pairs no two.
const doc = (name, n) => ({ title: `${name} ${'x'.repeat(n * 7)}`, blocks: [{ type: 'heading', level: 2, text: name }, { type: 'paragraph', text: words(n) }] });
const put = (dir, name, value) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
};

let n = 0;
/** guides/ with three docs of 11 words, reference/ with two of 51 (one in reference/sub/), committed. */
function tree() {
  const dir = path.join(tmp, `docs-${n++}`);
  for (const [name, value] of [['guides/a.json', doc('A', 10)], ['guides/b.json', doc('B', 10)], ['guides/c.json', doc('C', 10)], ['reference/d.json', doc('D', 50)], ['reference/sub/e.json', doc('E', 50)]]) put(dir, name, value);
  for (const args of [['init', '-q'], ['add', '.'], ['commit', '-q', '-m', 'First']]) execFileSync('git', ['-C', dir, ...args]);
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--by folder gives one line per folder at depth 1, most words first, and a third for reference/sub at depth 2', async () => {
  const dir = tree();
  const r = await call(['stats', dir, '--by', 'folder']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${path.join(dir, 'reference')}: 2 docs, 102 words, 2 headings, 0 links, 0 images, 1 min read\n` +
      `${path.join(dir, 'guides')}: 3 docs, 33 words, 3 headings, 0 links, 0 images, 1 min read\n` +
      'total: 5 docs, 135 words, 5 headings, 0 links, 0 images, 1 min read\n',
  );
  const deep = (await call(['stats', dir, '--by', 'folder', '--depth', '2'])).stdout.trimEnd().split('\n');
  // reference and reference/sub tie at 51 words, so they go by name; guides has 33.
  assert.deepEqual(deep.map((l) => l.split(':')[0]), [path.join(dir, 'reference'), path.join(dir, 'reference', 'sub'), path.join(dir, 'guides'), 'total']);
  assert.match(deep[0], /: 1 doc, 51 words/);
  assert.match(deep[1], /: 1 doc, 51 words/);
  assert.match(deep[2], /: 3 docs, 33 words/);
});

test('--json and --markdown hold the same rows and total as the text', async () => {
  const dir = tree();
  const json = JSON.parse((await call(['stats', dir, '--by', 'folder', '--json'])).stdout);
  assert.deepEqual(Object.keys(json), ['by', 'depth', 'folders', 'total']);
  assert.deepEqual([json.by, json.depth], ['folder', 1]);
  assert.deepEqual(json.folders, [
    { folder: path.join(dir, 'reference'), docs: 2, words: 102, minutes: 1, headings: 2, links: 0, images: 0 },
    { folder: path.join(dir, 'guides'), docs: 3, words: 33, minutes: 1, headings: 3, links: 0, images: 0 },
  ]);
  assert.deepEqual(json.total, { docs: 5, words: 135, minutes: 1, headings: 5, links: 0, images: 0 });
  const md = (await call(['stats', dir, '--by', 'folder', '--markdown'])).stdout.trimEnd().split('\n');
  assert.equal(md[0], '| Folder | Docs | Words | Minutes | Headings | Links | Images |');
  assert.deepEqual(md.slice(2), [`| ${path.join(dir, 'reference')} | 2 | 102 | 1 | 2 | 0 | 0 |`, `| ${path.join(dir, 'guides')} | 3 | 33 | 1 | 3 | 0 | 0 |`, '| **Total** | 5 | 135 | 1 | 5 | 0 | 0 |']);
});

test('--authors adds each folder its top author by words', async () => {
  const dir = tree();
  const json = JSON.parse((await call(['stats', dir, '--by', 'folder', '--authors', '--json'])).stdout);
  assert.deepEqual(json.folders.map((f) => [path.basename(f.folder), f.author]), [['reference', { name: 'Test', words: 102 }], ['guides', { name: 'Test', words: 33 }]]);
  assert.match((await call(['stats', dir, '--by', 'folder', '--authors'])).stdout, /reference: 2 docs, 102 words, .*, top author Test \(102 words\)\n/);
});

test('with --since HEAD each folder carries then, now and delta, a doc added since counted on the now side', async () => {
  const dir = tree();
  put(dir, 'guides/a.json', doc('A', 15));
  put(dir, 'reference/sub/f.json', doc('F', 3));
  const r = await call(['stats', dir, '--by', 'folder', '--since', 'HEAD']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${path.join(dir, 'reference')}: docs 2 → 3 (+1), words 102 → 106 (+4), headings 2 → 3 (+1), links 0 → 0 (0), images 0 → 0 (0)\n` +
      `${path.join(dir, 'guides')}: docs 3 → 3 (0), words 33 → 38 (+5), headings 3 → 3 (0), links 0 → 0 (0), images 0 → 0 (0)\n` +
      'total: docs 5 → 6 (+1), words 135 → 144 (+9), headings 5 → 6 (+1), links 0 → 0 (0), images 0 → 0 (0)\n',
  );
  const json = JSON.parse((await call(['stats', dir, '--by', 'folder', '--since', 'HEAD', '--json'])).stdout);
  assert.deepEqual(Object.keys(json), ['since', 'by', 'depth', 'folders', 'total']);
  const guides = json.folders.find((f) => path.basename(f.folder) === 'guides');
  assert.deepEqual([guides.then.words, guides.now.words, guides.delta.words], [33, 38, 5]);
  const md = (await call(['stats', dir, '--by', 'folder', '--since', 'HEAD', '--markdown'])).stdout.trimEnd().split('\n');
  assert.equal(md[0], '| Folder | Docs | Words | Headings | Links | Images |');
  assert.equal(md.at(-1), '| **Total** | 5 → 6 (+1) | 135 → 144 (+9) | 5 → 6 (+1) | 0 → 0 (0) | 0 → 0 (0) |');
});

test('--by takes folder only, --depth goes with it, and it refuses stdin and the per-doc views', async () => {
  const dir = tree();
  const refused = async (args, words) => {
    const r = await call(['stats', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr.includes(words), `${args.join(' ')}: ${r.stderr}`);
  };
  await refused([dir, '--by', 'tag'], '--by takes folder, not "tag"');
  await refused([dir, '--depth', '2'], '--depth goes with --by folder');
  await refused(['--by', 'folder'], '--by reads files and folders, not stdin');
  await refused([dir, '--by', 'folder', '--top', '2'], '--by cannot be used with --top');
  await refused([dir, '--by', 'folder', '--csv'], '--by cannot be used with --csv');
  await refused([dir, '--by', 'folder', '--authors', '--since', 'HEAD'], '--authors cannot be used with --since');
});
