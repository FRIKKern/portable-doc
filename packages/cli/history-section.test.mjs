// SPDX-License-Identifier: Apache-2.0
// history <file> --section <key> lists only the commits that changed one section, with words added and
// removed in it and the author, following the heading back through a rename. Each repo is a throwaway.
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
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['history', ...args], io);
  return r;
}

const h = (text, id) => ({ ...(id ? { id } : {}), type: 'heading', level: 2, text });
const p = (id, text) => ({ id, type: 'paragraph', text });
let n = 0;

/** A repo with one commit of guide.json per step: [subject, date, author, blocks]. */
function repo(steps) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  for (const [subject, date, author, blocks] of steps) {
    fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ blocks }));
    git({}, 'add', '.');
    git({ GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: 'a@example.com', GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` }, 'commit', '-q', '-m', subject);
  }
  return path.join(dir, 'guide.json');
}

// Four commits: create the doc, edit Install, edit Usage, rename Install to Installation and edit it.
// The headings have no ids, so the rename is followed by the closest heading text.
const story = () =>
  repo([
    ['Create', '2026-01-01', 'Ada', [h('Install'), p('i', 'Run the installer.'), h('Usage'), p('u', 'Open it.')]],
    ['Edit Install', '2026-02-01', 'Ben', [h('Install'), p('i', 'Run the installer twice.'), h('Usage'), p('u', 'Open it.')]],
    ['Edit Usage', '2026-03-01', 'Cy', [h('Install'), p('i', 'Run the installer twice.'), h('Usage'), p('u', 'Open it daily.')]],
    ['Rename Install', '2026-04-01', 'Di', [h('Installation'), p('i', 'Run the installer twice, then check.'), h('Usage'), p('u', 'Open it daily.')]],
  ]);

test('history --section #installation lists the three commits that touched it, following the rename', async () => {
  const file = story();
  const r = await call([file, '--section', '#installation', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.date, x.author, x.path, x.heading, x.words, x.note]), [
    // Words split at white space: Install went and Installation came, and "twice." became "twice, then check."
    ['Rename Install', '2026-04-01', 'Di', 'guide.json', 'Installation', { added: 4, removed: 2 }, null],
    ['Edit Install', '2026-02-01', 'Ben', 'guide.json', 'Install', { added: 2, removed: 1 }, null],
    ['Create', '2026-01-01', 'Ada', 'guide.json', 'Install', { added: 4, removed: 0 }, null],
  ]);
  for (const x of rows) assert.ok(x.commit.startsWith(x.short) && x.short.length >= 7, x.short);

  const text = await call([file, '--section', '#installation']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, text.stdout);
  assert.match(lines[0], /^[0-9a-f]{7,}  2026-04-01  Di  Rename Install  words \+4 -2$/);
  assert.match(lines[1], /^[0-9a-f]{7,}  2026-02-01  Ben  Edit Install  words \+2 -1  as "Install"$/);

  const md = await call([file, '--section', '#installation', '--markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^\| Commit \| Date \| Author \| Subject \| Heading \| Words \|\n/);
  assert.match(md.stdout, /\| 2026-01-01 \| Ada \| Create \| Install \| \+4 -0 \|/);

  const usage = await call([file, '--section', '#usag', '--json']);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /no section #usag at the newest commit\nDid you mean #usage\?/);

  const other = await call([file, '--section', '#usage', '--limit', '1', '--json']);
  assert.equal(other.status, 0, other.stderr);
  assert.deepEqual(JSON.parse(other.stdout).map((x) => [x.subject, x.words]), [['Edit Usage', { added: 2, removed: 1 }]]);
});

test('history --section follows a heading by its id through a full rename, and stops where the section first appears', async () => {
  const file = repo([
    ['Intro', '2026-01-01', 'Ada', [h('Intro'), p('a', 'Hello.')]],
    ['Add setup', '2026-02-01', 'Ben', [h('Intro'), p('a', 'Hello.'), h('Setup', 'setup'), p('s', 'Plug it in.')]],
    ['Retitle', '2026-03-01', 'Cy', [h('Intro'), p('a', 'Hello.'), h('Getting ready', 'setup'), p('s', 'Plug it in.')]],
  ]);
  const r = await call([file, '--section', 'setup', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((x) => [x.subject, x.heading, x.words]), [
    ['Retitle', 'Getting ready', { added: 2, removed: 1 }],
    ['Add setup', 'Setup', { added: 4, removed: 0 }],
  ]);
});
