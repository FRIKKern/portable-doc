// SPDX-License-Identifier: Apache-2.0
// history <file> --section #anchor lists only the commits that changed one heading's section, with words
// added and removed and the author, following the heading through a rename. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-history-section-')));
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

const h = (text) => ({ type: 'heading', level: 2, text });
const p = (id, text) => ({ id, type: 'paragraph', text });
const doc = (install, installText, usageText) => JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, h(install), p('i1', installText), h('Usage'), p('u1', usageText)] });

// Four commits: create the doc, edit Install, edit Usage, rename Install to Installation and edit it (by another author).
function repo() {
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  const steps = [
    ['Create the guide', '2026-01-01', 'Test', doc('Install', 'Run the installer once.', 'Open the app.')],
    ['Edit Install', '2026-02-01', 'Test', doc('Install', 'Run the new installer once.', 'Open the app.')],
    ['Edit Usage', '2026-03-01', 'Test', doc('Install', 'Run the new installer once.', 'Open the app and read.')],
    ['Rename Install', '2026-04-01', 'Ada', doc('Installation', 'Run the new installer twice.', 'Open the app and read.')],
  ];
  for (const [subject, date, author, text] of steps) {
    fs.writeFileSync(path.join(dir, 'guide.json'), text);
    git({}, 'add', '.');
    git({ GIT_AUTHOR_NAME: author, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` }, 'commit', '-q', '-m', subject);
  }
  return path.join(dir, 'guide.json');
}

const file = repo();

test('history --section #installation lists the three commits that touched it, following the rename', async () => {
  const r = await call([file, '--section', '#installation', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.date, x.author, x.path, x.heading, x.words, x.note]), [
    ['Rename Install', '2026-04-01', 'Ada', 'guide.json', 'Installation', { added: 2, removed: 2 }, null],
    ['Edit Install', '2026-02-01', 'Test', 'guide.json', 'Install', { added: 1, removed: 0 }, null],
    ['Create the guide', '2026-01-01', 'Test', 'guide.json', 'Install', { added: 5, removed: 0 }, 'the section first appears'],
  ]);
  for (const x of rows) {
    assert.ok(x.commit.startsWith(x.short) && x.short.length >= 7, x.short);
    assert.deepEqual(Object.keys(x), ['commit', 'short', 'date', 'author', 'subject', 'path', 'heading', 'words', 'note']);
  }

  const text = await call([file, '--section', '#installation']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, text.stdout);
  assert.match(lines[0], /^[0-9a-f]{7,}  2026-04-01  Ada  Rename Install  words \+2 -2$/);
  assert.match(lines[1], /^[0-9a-f]{7,}  2026-02-01  Test  Edit Install  words \+1 -0  as "Install"$/);
  assert.match(lines[2], /^[0-9a-f]{7,}  2026-01-01  Test  Create the guide  words \+5 -0  as "Install"  \(the section first appears\)$/);

  const md = await call([file, '--section', '#installation', '--markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^\| Commit \| Date \| Author \| Subject \| Heading \| Words \|\n/);
  assert.match(md.stdout, /\| 2026-04-01 \| Ada \| Rename Install \| Installation \| \+2 -2 \|/);
});

test('history --section takes --limit, and the Usage section lists only its own commits', async () => {
  const one = JSON.parse((await call([file, '--section', '#installation', '--limit', '1', '--json'])).stdout);
  assert.deepEqual(one.map((x) => x.subject), ['Rename Install']);
  const usage = JSON.parse((await call([file, '--section', '#usage', '--json'])).stdout);
  assert.deepEqual(usage.map((x) => [x.subject, x.words]), [['Edit Usage', { added: 3, removed: 1 }], ['Create the guide', { added: 4, removed: 0 }]]);
});

test('history --section names the closest section when the newest version has none by that key', async () => {
  const r = await call([file, '--section', '#instalation']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no section #instalation at the newest commit\nDid you mean #installation\?/);
});

test('history without --section keeps its rows as they were, with no author', async () => {
  const rows = JSON.parse((await call([file, '--json'])).stdout);
  assert.equal(rows.length, 4);
  assert.deepEqual(Object.keys(rows[0]), ['commit', 'short', 'date', 'subject', 'path', 'words', 'blocks', 'note']);
});
