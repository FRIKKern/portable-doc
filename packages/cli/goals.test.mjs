// SPDX-License-Identifier: Apache-2.0
// goals lists portable-doc.json's writing targets with words, percent, days left and state at an
// injected day; --overdue exits 1; a section goal counts that section; stats --goals and report show the same rows.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { esc } from './diff-html.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-goals-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the goals' start days come from: no user or system config.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });
const heading = (text) => ({ type: 'heading', level: 2, text });
const repo = path.join(tmp, 'docs');
fs.mkdirSync(repo);
const put = (dir, name, value) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value)}\n`);
// guide.json: 11 words, 5 of them in its Setup section; plan.json 4; notes.json 2.
put(repo, 'guide.json', { title: 'Guide', blocks: [para('Intro words here.'), heading('Setup'), para('Run the installer now.'), heading('Use'), para('Open it.')] });
put(repo, 'plan.json', { title: 'Plan', blocks: [para('Plan the boat trip.')] });
put(repo, 'notes.json', { title: 'Notes', blocks: [para('Some notes.')] });
put(repo, 'portable-doc.json', {
  goals: [
    { path: 'guide.json', words: 10, owner: '@ana' },
    { path: 'plan.json', words: 100, due: '2026-12-31' },
    { path: 'notes.json', words: 50, due: '2026-12-01', owner: 'Bo Ek' },
    { path: 'guide.json', section: 'Setup', words: 6, due: '2026-12-20' },
  ],
});
// Each goal first appears in git on 2026-11-01: the start of its straight line.
const day = { GIT_AUTHOR_DATE: '2026-11-01T12:00:00Z', GIT_COMMITTER_DATE: '2026-11-01T12:00:00Z' };
for (const args of [['init', '-q'], ['add', '.'], ['commit', '-q', '-m', 'Set the goals']]) execFileSync('git', ['-C', repo, ...args], { env: { ...process.env, ...day } });

const TODAY = ['--today', '2026-12-04'];
const LINES = [
  'guide.json: 11 of 10 words (110%), no due date, met, owner @ana\n',
  'plan.json: 4 of 100 words (4%), 27 days left to 2026-12-31, behind\n',
  'notes.json: 2 of 50 words (4%), 3 days past 2026-12-01, overdue, owner Bo Ek\n',
  'guide.json section "Setup": 5 of 6 words (83%), 16 days left to 2026-12-20, on track\n',
];

test('goals lists each goal with its words, percent, days left and state at the given day', async () => {
  const r = await call(['goals', repo, ...TODAY]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, LINES.join(''));
  const json = await call(['goals', repo, '--json', ...TODAY]);
  const rows = JSON.parse(json.stdout);
  assert.deepEqual(rows[1], { path: 'plan.json', section: null, owner: null, target: 100, words: 4, percent: 4, due: '2026-12-31', daysLeft: 27, start: '2026-11-01', state: 'behind' });
  assert.deepEqual(rows.map((g) => g.state), ['met', 'behind', 'overdue', 'on track']);
});

test('a section goal counts that section only', async () => {
  const rows = JSON.parse((await call(['goals', repo, '--json', ...TODAY])).stdout);
  assert.deepEqual([rows[0].words, rows[3].section, rows[3].words], [11, 'Setup', 5]);
});

test('--overdue lists only the overdue goal and exits 1', async () => {
  const r = await call(['goals', repo, '--overdue', ...TODAY]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, LINES[2]);
  const none = await call(['goals', repo, '--overdue', '--today', '2026-11-20']);
  assert.deepEqual([none.status, none.stdout], [0, 'no goal is overdue\n']);
});

test('a goal on a path outside the folder is a config error', async () => {
  for (const [i, outside] of ['../plan.json', '/etc/plan.json', 'docs/../../plan.json'].entries()) {
    const dir = path.join(tmp, `outside-${i}`);
    fs.mkdirSync(dir);
    put(dir, 'portable-doc.json', { goals: [{ path: outside, words: 10 }] });
    const r = await call(['goals', dir, ...TODAY]);
    assert.equal(r.status, 2, outside);
    assert.match(r.stderr, /"goals\[0\]\.path" must be a doc's path inside this file's folder/, outside);
  }
});

test('stats --goals and the report page show the same rows as goals', async () => {
  const goals = await call(['goals', repo, ...TODAY]);
  const stats = await call(['stats', '--goals', repo, ...TODAY]);
  assert.deepEqual([stats.status, stats.stdout], [0, goals.stdout]);
  const json = (await call(['goals', repo, '--json', ...TODAY])).stdout;
  assert.equal((await call(['stats', '--goals', repo, '--json', ...TODAY])).stdout, json);
  const here = process.cwd();
  process.chdir(repo);
  try {
    const page = await call(['report', '.', ...TODAY]);
    assert.equal(page.status, 0, page.stderr);
    assert.ok(page.stdout.includes(`<h2>Goals</h2>\n<ul>\n${LINES.map((l) => `<li>${esc(l.trimEnd())}</li>`).join('\n')}\n</ul>\n`), page.stdout);
    const data = JSON.parse((await call(['report', '.', '--json', ...TODAY])).stdout);
    assert.deepEqual(data.goals, JSON.parse(json));
  } finally {
    process.chdir(here);
  }
});
