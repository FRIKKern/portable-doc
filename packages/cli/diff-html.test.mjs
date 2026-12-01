// SPDX-License-Identifier: Apache-2.0
// diff --html writes one self-contained page: word-level marks, escaped text, one section per doc for folders.
// Files, folders and a git repo are throwaways under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-html-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that --rev spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['diff', ...args], io);
  return r;
}
let n = 0;
const write = (file, blocks) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ blocks }));
  return file;
};
const doc = (blocks) => write(path.join(tmp, `doc-${n++}.json`), blocks);
const p = (id, text) => ({ id, type: 'paragraph', text });

test('diff --html -o writes one page: a changed paragraph gets <del>old</del><ins>new</ins>, an added block shows whole', async () => {
  const out = path.join(tmp, 'report.html');
  const r = await call([doc([p('a', 'The old fox.'), p('b', 'Gone soon.')]), doc([p('a', 'The new fox.'), p('c', 'Brand new words.')]), '--html', '-o', out]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '', '']);
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>/);
  assert.match(page, /<p class="summary">1 added, 1 removed, 1 changed<\/p>/);
  assert.match(page, /The <del>old<\/del><ins>new<\/ins> fox\./);
  assert.match(page, /<ins>Brand new words\.<\/ins>/);
  assert.match(page, /<del>Gone soon\.<\/del>/);
  // Self-contained: no script, nothing loaded, light and dark.
  assert.doesNotMatch(page, /<script|<link|src=/i);
  assert.match(page, /prefers-color-scheme: dark/);
});

test('diff --html escapes a <script> in block text, changed and added', async () => {
  const r = await call([doc([p('a', 'Plain words here.')]), doc([p('a', 'Plain <script>alert(1)</script> here.'), p('b', '<script>alert(2)</script> & "quotes"')]), '--html']);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /<script/i);
  assert.match(r.stdout, /<ins>&#60;script&#62;alert\(1\)&#60;\/script&#62;<\/ins>/);
  assert.match(r.stdout, /&#60;script&#62;alert\(2\)&#60;\/script&#62; &#38; &#34;quotes&#34;/);
});

test('diff --html for two folders gives one section per doc that differs', async () => {
  const [a, b] = ['old', 'new'].map((d) => path.join(tmp, `folders-${d}`));
  write(path.join(a, 'one.json'), [p('x', 'First draft.')]);
  write(path.join(b, 'one.json'), [p('x', 'Second draft.')]);
  write(path.join(a, 'same.json'), [p('s', 'Unchanged.')]);
  write(path.join(b, 'same.json'), [p('s', 'Unchanged.')]);
  write(path.join(b, 'guides/two.json'), [p('y', 'A new doc.')]);
  const r = await call([a, b, '--html']);
  assert.deepEqual([r.status, r.stderr], [1, '']);
  const sections = [...r.stdout.matchAll(/<section class="doc (\w+)">\n<h2>([^<]*)<\/h2>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(sections, [['added', 'guides/two.json'], ['changed', 'one.json']]);
  assert.match(r.stdout, /<del>First<\/del><ins>Second<\/ins> draft\./);
  assert.match(r.stdout, /<p class="summary">1 added, 1 changed<\/p>/);
});

test('diff --html --rev compares the file with its last commit', async () => {
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  const file = write(path.join(dir, 'guide.json'), [p('a', 'The quick brown fox.')]);
  git('add', '.');
  git('commit', '-qm', 'one');
  write(file, [p('a', 'The quick red fox.')]);
  const r = await call([file, '--rev', 'HEAD', '--html']);
  assert.deepEqual([r.status, r.stderr], [1, '']);
  assert.match(r.stdout, /The quick <del>brown<\/del><ins>red<\/ins> fox\./);
});

test('diff --html cannot go with another output form, and -o needs --html or would overwrite an input', async () => {
  const [a, b] = [doc([p('a', 'One.')]), doc([p('a', 'Two.')])];
  for (const flag of ['--json', '--markdown', '--stat', '--text']) {
    const r = await call([a, b, '--html', flag]);
    assert.equal(r.status, 2, flag);
    assert.match(r.stderr, new RegExp(`--html cannot go with ${flag}`));
  }
  const bare = await call([a, b, '-o', path.join(tmp, 'x.html')]);
  assert.deepEqual([bare.status, /-o goes with --html/.test(bare.stderr)], [2, true]);
  const over = await call([a, b, '--html', '-o', b]);
  assert.deepEqual([over.status, /would overwrite an input/.test(over.stderr)], [2, true]);
  assert.equal(JSON.parse(fs.readFileSync(b, 'utf8')).blocks[0].text, 'Two.');
});
