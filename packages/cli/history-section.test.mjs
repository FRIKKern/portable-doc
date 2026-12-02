// SPDX-License-Identifier: Apache-2.0
// history --section lists only the commits that changed one heading's section, following the heading through
// a rename by its closest text. Each repo is a throwaway under os.tmpdir().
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
const doc = (install, installText, usageText) => JSON.stringify({ blocks: [h(install), p('i1', installText), h('Usage'), p('u1', usageText)] });

/** Four commits: create the doc, edit Install, edit Usage, rename Install to Installation and edit it. */
function repo() {
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  const steps = [
    ['Create', '2026-01-01', doc('Install', 'Run npm install.', 'Run the tool.')],
    ['Edit Install', '2026-02-01', doc('Install', 'Run npm install now.', 'Run the tool.')],
    ['Edit Usage', '2026-03-01', doc('Install', 'Run npm install now.', 'Run the tool daily.')],
    ['Rename Install', '2026-04-01', doc('Installation', 'Run npm ci now.', 'Run the tool daily.')],
  ];
  for (const [subject, date, text] of steps) {
    fs.writeFileSync(path.join(dir, 'guide.json'), text);
    git({}, 'add', '.');
    git({ GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` }, 'commit', '-q', '-m', subject);
  }
  return path.join(dir, 'guide.json');
}

const file = repo();

test('history --section lists the three commits that touched the section, following the rename', async () => {
  const r = await call([file, '--section', '#installation', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => [x.subject, x.date, x.author, x.heading, x.words, x.note]), [
    ['Rename Install', '2026-04-01', 'Test', 'Installation', { added: 2, removed: 2 }, null],
    ['Edit Install', '2026-02-01', 'Test', 'Install', { added: 1, removed: 0 }, null],
    ['Create', '2026-01-01', 'Test', 'Install', { added: 4, removed: 0 }, null],
  ]);
  for (const x of rows) assert.ok(x.commit.startsWith(x.short) && x.short.length >= 7, x.short);

  const text = await call([file, '--section', '#installation']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 3, text.stdout);
  assert.match(lines[0], /^[0-9a-f]{7,}  2026-04-01  Test  Rename Install  words \+2 -2  in "Installation"$/);

  const usage = await call([file, '--section', 'usage', '--json']);
  assert.deepEqual(JSON.parse(usage.stdout).map((x) => [x.subject, x.words]), [
    ['Edit Usage', { added: 1, removed: 0 }],
    ['Create', { added: 4, removed: 0 }],
  ]);
});

test('history --section exits 2 for a section the newest version has not, naming the closest', async () => {
  const r = await call([file, '--section', '#instalation']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no section "#instalation", did you mean "#installation"\?/);
  assert.equal((await call([file, '--section', ''])).status, 2);
});
