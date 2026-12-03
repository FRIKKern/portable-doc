// SPDX-License-Identifier: Apache-2.0
// history --section lists only the commits that changed one section, following its heading through a rename.
// Each repo is a throwaway under os.tmpdir().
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
const doc = (install, installText, usageText) => JSON.stringify({ blocks: [h(install), p('i', installText), h('Usage'), p('u', usageText)] });

/** A repo with one commit per step: [subject, author, date, doc text]. */
function repo(steps) {
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  for (const [subject, author, date, text] of steps) {
    fs.writeFileSync(path.join(dir, 'guide.json'), text);
    git({}, 'add', '.');
    git({ GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: 'a@example.com', GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` }, 'commit', '-q', '-m', subject);
  }
  return path.join(dir, 'guide.json');
}

const file = repo([
  ['Create the guide', 'Alpha', '2026-01-01', doc('Install', 'Run the installer', 'Open a doc')],
  ['Edit Install', 'Bravo', '2026-02-01', doc('Install', 'Run the installer twice', 'Open a doc')],
  ['Edit Usage', 'Charlie', '2026-03-01', doc('Install', 'Run the installer twice', 'Open a doc and read it')],
  ['Rename Install', 'Delta', '2026-04-01', doc('Installation', 'Run the new installer twice', 'Open a doc and read it')],
]);

test('history --section #installation lists the three commits that touched it, through the rename', async () => {
  const r = await call([file, '--section', '#installation', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.author, x.date, x.heading, x.words]), [
    ['Rename Install', 'Delta', '2026-04-01', 'Installation', { added: 2, removed: 1 }],
    ['Edit Install', 'Bravo', '2026-02-01', 'Install', { added: 1, removed: 0 }],
    ['Create the guide', 'Alpha', '2026-01-01', 'Install', { added: 4, removed: 0 }],
  ]);
  for (const x of rows) assert.ok(x.commit.startsWith(x.short) && x.path === 'guide.json', x.short);

  const text = await call([file, '--section', '#installation']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, text.stdout);
  assert.match(lines[0], /^[0-9a-f]{7,}  2026-04-01  Delta  Rename Install  words \+2 -1$/);

  const md = await call([file, '--section', '#installation', '--markdown', '--limit', '1']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^\| Commit \| Date \| Author \| Subject \| Words \|\n\|---\|---\|---\|---\|---\|\n\| `[0-9a-f]+` \| 2026-04-01 \| Delta \| Rename Install \| \+2 -1 \|\n$/);
});

test('history --section #usage lists the commits that touched Usage only', async () => {
  const rows = JSON.parse((await call([file, '--section', '#usage', '--json'])).stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.words]), [
    ['Edit Usage', { added: 3, removed: 0 }],
    ['Create the guide', { added: 4, removed: 0 }],
  ]);
});

test('history --section names the closest section when the newest version has not that one', async () => {
  const r = await call([file, '--section', '#instalation']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no section #instalation in its newest version\nDid you mean #installation\?/);
  assert.equal((await call([file, '--section', ''])).status, 2, 'an empty --section is a usage error');
});
