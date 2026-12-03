// SPDX-License-Identifier: Apache-2.0
// stats --since <ref> counts each doc at a git commit and now: added, removed, grown and renamed docs.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-since-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that stats spawns inherits these: no user or system config, and no checkout above tmp.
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
  r.status = await main(['stats', ...args], io);
  return r;
}

const words = (n, word) => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ');
const doc = (title, text, more = []) => JSON.stringify({ blocks: [{ id: 'h', type: 'heading', level: 1, text: title }, { id: 'p', type: 'paragraph', text }, ...more] });
let n = 0;

/**
 * A repo whose first commit holds grow.json (1 heading, 10 words), gone.json, same.json and old.json;
 * the second adds added.json (its image counts 2 words, "Image (a.png)", as render --format text prints it),
 * grows grow.json by 40 words, deletes gone.json and git mv's old.json to moved.json.
 */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  git('init', '-q');
  write('grow.json', doc('Grow', words(9, 'g')));
  write('gone.json', doc('Gone', words(7, 'x')));
  write('same.json', doc('Same', words(5, 's')));
  write('old.json', doc('Moving', words(30, 'm')));
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  write('added.json', doc('Added', words(11, 'a'), [{ id: 'i', type: 'image', src: 'a.png' }]));
  write('grow.json', doc('Grow', `${words(9, 'g')} ${words(40, 'n')}`));
  git('rm', '-q', 'gone.json');
  git('mv', 'old.json', 'moved.json');
  git('add', '.');
  git('commit', '-q', '-m', 'two');
  return dir;
}

test('stats --since HEAD~1 lists the added, removed, grown and renamed docs then and now, with a total, and leaves out the unchanged one', async () => {
  const dir = repo();
  const at = (name) => path.join(dir, name);
  const r = await call([dir, '--since', 'HEAD~1']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    [
      `${at('added.json')} (added): words 0 → 14 (+14), headings 0 → 1 (+1), links 0 → 0 (0), images 0 → 1 (+1)`,
      `${at('gone.json')} (removed): words 8 → 0 (-8), headings 1 → 0 (-1), links 0 → 0 (0), images 0 → 0 (0)`,
      `${at('grow.json')}: words 10 → 50 (+40), headings 1 → 1 (0), links 0 → 0 (0), images 0 → 0 (0)`,
      `${at('moved.json')} (was ${at('old.json')}): words 31 → 31 (0), headings 1 → 1 (0), links 0 → 0 (0), images 0 → 0 (0)`,
      'total: 4 docs, 1 added, 1 removed: words 49 → 95 (+46), headings 3 → 3 (0), links 0 → 0 (0), images 0 → 1 (+1)',
      '',
    ].join('\n'),
  );
  assert.ok(!r.stdout.includes('same.json'), r.stdout);
});

test('stats --since --json gives { file, then, now, delta } rows, --all adds the unchanged doc, --markdown a table', async () => {
  const dir = repo();
  const r = await call([dir, '--since', 'HEAD~1', '--json', '--all']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const by = Object.fromEntries(out.docs.map((d) => [path.basename(d.file), d]));
  assert.deepEqual(Object.keys(by), ['added.json', 'gone.json', 'grow.json', 'moved.json', 'same.json']);
  assert.deepEqual(by['grow.json'], { file: path.join(dir, 'grow.json'), status: 'changed', then: { words: 10, headings: 1, links: 0, images: 0 }, now: { words: 50, headings: 1, links: 0, images: 0 }, delta: { words: 40, headings: 0, links: 0, images: 0 } });
  assert.deepEqual([by['added.json'].then, by['gone.json'].now, by['moved.json'].from, by['same.json'].status], [null, null, path.join(dir, 'old.json'), 'unchanged']);
  assert.deepEqual([out.since, out.total.docs, out.total.delta], ['HEAD~1', 5, { words: 46, headings: 0, links: 0, images: 1 }]);
  const md = (await call([dir, '--since', 'HEAD~1', '--markdown'])).stdout.trimEnd().split('\n');
  assert.deepEqual(md.slice(0, 2), ['| File | Words | Headings | Links | Images |', '| --- | ---: | ---: | ---: | ---: |']);
  assert.equal(md[4], `| ${path.join(dir, 'grow.json')} | 10 → 50 (+40) | 1 → 1 (0) | 0 → 0 (0) | 0 → 0 (0) |`);
  assert.deepEqual([md.length, md[6]], [7, '| **Total** (4 docs, 1 added, 1 removed) | 49 → 95 (+46) | 3 → 3 (0) | 0 → 0 (0) | 0 → 1 (+1) |']);
});

test('stats --since HEAD says no doc changed; a ref that is no commit, a folder outside git or --csv exits 2', async () => {
  const dir = repo();
  const outside = path.join(tmp, 'plain');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'a.json'), doc('A', 'one'));
  for (const [args, status, out] of [
    [[dir, '--since', 'HEAD'], 0, /^no doc changed since HEAD\n$/],
    [[dir, '--since', 'no-such-ref'], 2, /no such commit/],
    [[outside, '--since', 'HEAD'], 2, /needs a git checkout/],
    [[dir, '--since', 'HEAD', '--csv'], 2, /--since cannot be used with --csv/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, status, args.join(' '));
    assert.match(status ? r.stderr : r.stdout, out);
  }
});
