// SPDX-License-Identifier: Apache-2.0
// history <file> lists the commits that changed a doc, renames followed, with word and block deltas.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-history-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that history spawns inherits these: no user or system config, and no checkout above tmp.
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
  r.status = await main(['history', ...args], io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
let n = 0;

/** A repo with one commit per step: [subject, date, file name, its text], a new name renaming the old file. */
function repo(steps) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  let last = null;
  for (const [subject, date, name, text] of steps) {
    if (last && last !== name) git({}, 'mv', last, name);
    if (text !== undefined) fs.writeFileSync(path.join(dir, name), text);
    git({}, 'add', '.');
    git({ GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` }, 'commit', '-q', '-m', subject);
    last = name;
  }
  return path.join(dir, last);
}

const grown = () =>
  repo([
    ['First draft', '2026-01-01', 'old.json', JSON.stringify({ blocks: [p('a', 'One two three.'), p('b', 'Four five.')] })],
    ['Grow', '2026-02-01', 'old.json', JSON.stringify({ blocks: [p('a', 'One two four.'), p('b', 'Four five.'), p('c', 'Six seven eight.')] })],
    ['Rename', '2026-03-01', 'guide.json'],
  ]);

test('history lists three commits newest first, through a rename, with word and block deltas', async () => {
  const file = grown();
  const r = await call([file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.date, x.path, x.words, x.blocks, x.note]), [
    ['Rename', '2026-03-01', 'guide.json', { added: 0, removed: 0 }, { added: 0, removed: 0, moved: 0, changed: 0 }, null],
    ['Grow', '2026-02-01', 'old.json', { added: 4, removed: 1 }, { added: 1, removed: 0, moved: 0, changed: 1 }, null],
    ['First draft', '2026-01-01', 'old.json', { added: 5, removed: 0 }, { added: 2, removed: 0, moved: 0, changed: 0 }, null],
  ]);
  for (const x of rows) assert.ok(x.commit.startsWith(x.short) && x.short.length >= 7, x.short);

  const text = await call([file]);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, text.stdout);
  assert.match(lines[1], /^[0-9a-f]{7,}  2026-02-01  Grow  words \+4 -1  blocks \+1 -0 >0 ~1$/);

  const md = await call([file, '--markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.equal(md.stdout.split('\n')[0], '| Commit | Date | Subject | Words | Blocks |');
  assert.match(md.stdout, /\| 2026-02-01 \| Grow \| \+4 -1 \| \+1 -0 >0 ~1 \|\n/);
});

test('history --limit keeps the newest, and --since measures its oldest row against the commit before', async () => {
  const file = grown();
  assert.deepEqual(JSON.parse((await call([file, '--json', '--limit', '1'])).stdout).map((x) => x.subject), ['Rename']);
  const since = JSON.parse((await call([file, '--json', '--since', '2026-01-15'])).stdout);
  assert.deepEqual(since.map((x) => [x.subject, x.words]), [['Rename', { added: 0, removed: 0 }], ['Grow', { added: 4, removed: 1 }]]);
});

test('a commit where the file is not valid JSON gets a note instead of counts', async () => {
  const file = repo([
    ['Start', '2026-01-01', 'doc.json', JSON.stringify([p('a', 'Hello there.')])],
    ['Break', '2026-01-02', 'doc.json', '{ "blocks": ['],
    ['Mend', '2026-01-03', 'doc.json', JSON.stringify([p('a', 'Hello again.')])],
  ]);
  const r = await call([file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((x) => [x.subject, x.note, x.words]), [
    ['Mend', 'not valid JSON at the commit before', null],
    ['Break', 'not valid JSON at this commit', null],
    ['Start', null, { added: 2, removed: 0 }],
  ]);
});

test('history exits 2 for stdin, two outputs, a bad --limit, outside a repository and for a file no commit holds', async () => {
  const file = grown();
  assert.equal((await call(['-'])).status, 2);
  assert.equal((await call([file, '--json', '--markdown'])).status, 2);
  assert.equal((await call([file, '--limit', '0'])).status, 2);
  const outside = path.join(tmp, 'loose.json');
  fs.writeFileSync(outside, '[]');
  const r = await call([outside]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository/);
  const untracked = path.join(path.dirname(file), 'new.json');
  fs.writeFileSync(untracked, '[]');
  assert.match((await call([untracked])).stderr, /no commit in this repository holds it/);
});
