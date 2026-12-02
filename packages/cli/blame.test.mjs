// SPDX-License-Identifier: Apache-2.0
// blame <file> names the last commit that changed each block's content, not each JSON line.
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-blame-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that blame spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['blame', ...args], io);
  return r;
}

let n = 0;
/** A repo with one commit per step, [subject, author, date, text], all to guide.json. */
function repo(steps) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  for (const [subject, author, date, text] of steps) {
    fs.writeFileSync(path.join(dir, 'guide.json'), text);
    git({}, 'add', '.');
    const when = `${date}T12:00:00Z`;
    git({ GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: 'a@example.com', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }, 'commit', '-q', '-m', subject);
  }
  return path.join(dir, 'guide.json');
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const h = (id, text) => ({ id, type: 'heading', level: 2, text });
const one = [h('a', 'Install'), p('b', 'Run the installer first.'), h('c', 'Use'), p('d', 'Open a doc and check it.')];
const two = [h('a', 'Install'), p('b', 'Run npm install first.'), h('c', 'Use'), p('d', 'Open a doc and check it.')];
// The same doc as two, re-indented and with every block's keys in another order.
const reformatted = JSON.stringify({ blocks: two.map(({ id, type, ...rest }) => ({ ...rest, type, id })) }, null, 4);

const guide = () =>
  repo([
    ['First draft', 'Ada', '2026-01-01', JSON.stringify({ blocks: one })],
    ['Say npm', 'Lin', '2026-02-01', JSON.stringify({ blocks: two })],
    ['Re-indent', 'Max', '2026-03-01', reformatted],
  ]);

test('blame names the commit that edited a block, and the first commit for the rest, past a re-indent', async () => {
  const r = await call([guide(), '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((row) => [row.path, row.subject, row.author]), [
    ['/blocks/0', 'First draft', 'Ada'],
    ['/blocks/1', 'Say npm', 'Lin'],
    ['/blocks/2', 'First draft', 'Ada'],
    ['/blocks/3', 'First draft', 'Ada'],
  ]);
  assert.deepEqual(Object.keys(rows[1]), ['path', 'type', 'words', 'commit', 'short', 'author', 'date', 'subject']);
  assert.deepEqual([rows[1].type, rows[1].words, rows[1].date], ['paragraph', 'Run npm install first.', '2026-02-01']);
  assert.match(rows[1].commit, /^[0-9a-f]{40}$/);
});

test('blame prints a line per block: short hash, author, date, path, type and first words', async () => {
  const r = await call([guide()]);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^[0-9a-f]{7,}  Lin  2026-02-01  \/blocks\/1  paragraph  Run npm install first\.$/);
});

test('blame --section keeps one top-level heading and its blocks', async () => {
  const r = await call([guide(), '--section', '#use', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => row.path), ['/blocks/2', '/blocks/3']);
  const missing = await call([guide(), '--section', 'usee']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no section "usee", did you mean "use"\?/);
});

test('blame --deep names the commit that changed each nested block', async () => {
  const box = (inner) => ({ id: 'box', type: 'callout', slots: { body: [p('x', 'Stays.'), p('y', inner)] } });
  const file = repo([
    ['Add box', 'Ada', '2026-01-01', JSON.stringify({ blocks: [box('Old words.')] })],
    ['Edit box', 'Lin', '2026-02-01', JSON.stringify({ blocks: [box('New words.')] })],
  ]);
  const r = await call([file, '--deep', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => [row.path, row.subject]), [
    ['/blocks/0', 'Edit box'],
    ['/blocks/0/slots/body/0', 'Add box'],
    ['/blocks/0/slots/body/1', 'Edit box'],
  ]);
});

test('blame outside a git repository exits 2', async () => {
  const file = path.join(tmp, 'loose.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: one }));
  const r = await call([file]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository/);
});
