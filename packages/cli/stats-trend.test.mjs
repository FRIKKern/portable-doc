// SPDX-License-Identifier: Apache-2.0
// stats --trend week|month reads the docs at the last commit before each period's end; report --trend charts it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { stats } from './doc-stats.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-trend-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const text = (value) => ({ type: 'text', value });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (value) => ({ type: 'heading', level: 2, content: [text(value)] });
const A = { title: 'Alpha', blocks: [heading('Start'), para(text('one two three'))] };
const B = { title: 'Beta', blocks: [heading('Tides'), para(text('high water at noon today')), heading('More'), para(text('low water'))] };
const C = { title: 'Gamma', blocks: [para(text('see '), link('./gone.json', 'the old page'))] };
const A2 = { ...A, blocks: [...A.blocks, para(text('four five six seven'))] };
const words = (...docs) => docs.reduce((n, d) => n + stats(d).words, 0);

// Five weeks of commits in January 2026, Mondays being the 5th, 12th, 19th, 26th and 2 February;
// docs/ gains a, b and c, a grows, b is removed. A commit outside docs/ counts nothing.
const dir = path.join(tmp, 'repo');
const docs = path.join(dir, 'docs');
fs.mkdirSync(docs, { recursive: true });
const git = (args, date) => execFileSync('git', ['-C', dir, ...args], { env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) } });
const put = (name, doc) => fs.writeFileSync(path.join(docs, name), `${JSON.stringify(doc, null, 2)}\n`);
const commit = (date, message) => {
  git(['add', '-A']);
  git(['commit', '-q', '-m', message], `${date}T12:00:00Z`);
};
git(['init', '-q']);
put('a.json', A);
commit('2026-01-06', 'a');
put('b.json', B);
commit('2026-01-13', 'b');
put('c.json', C);
commit('2026-01-15', 'c, a dead link');
put('a.json', A2);
commit('2026-01-21', 'a grows');
fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a doc\n');
commit('2026-01-28', 'outside docs');
fs.rmSync(path.join(docs, 'b.json'));
commit('2026-02-03', 'b removed');

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const WEEKS = [
  { period: '2026-01-05', docs: 1, words: words(A), sections: 1 },
  { period: '2026-01-12', docs: 3, words: words(A, B, C), sections: 3 },
  { period: '2026-01-19', docs: 3, words: words(A2, B, C), sections: 3 },
  { period: '2026-01-26', docs: 3, words: words(A2, B, C), sections: 3 },
  { period: '2026-02-02', docs: 2, words: words(A2, C), sections: 1 },
];

test('--trend week gives one row a week, each at the last commit before its end', async () => {
  const r = await call(['stats', docs, '--trend', 'week', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), WEEKS.map((w) => ({ ...w, problems: null })));
  const table = await call(['stats', docs, '--trend', 'week']);
  assert.equal(table.status, 0, table.stderr);
  const lines = table.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 6, table.stdout);
  assert.match(lines[0], /^Period\s+Docs\s+Words\s+Sections$/);
  assert.match(lines[5], new RegExp(`^2026-02-02\\s+2\\s+${words(A2, C)}\\s+1$`));
});

test('--trend month gives one row a month', async () => {
  const r = await call(['stats', docs, '--trend', 'month', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((m) => [m.period, m.docs]), [['2026-01', 3], ['2026-02', 2]]);
});

test('--problems counts check problems by check each week, the newest as check counts them', async () => {
  const r = await call(['stats', docs, '--trend', 'week', '--problems', '--no-config', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((w) => w.problems.links), [0, 1, 1, 1, 1]);
  const now = JSON.parse((await call(['check', docs, '--json', '--no-config'])).stdout);
  for (const c of ['validate', 'lint', 'links']) assert.equal(rows[4].problems[c], now.filter((p) => p.check === c).length, c);
  const table = await call(['stats', docs, '--trend', 'week', '--problems', '--no-config']);
  assert.match(table.stdout.split('\n')[0], /Sections\s+Validate\s+Lint\s+Links$/);
});

test('--since leaves out the periods before the date', async () => {
  const r = await call(['stats', docs, '--trend', 'week', '--since', '2026-01-20', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((w) => w.period), ['2026-01-19', '2026-01-26', '2026-02-02']);
  assert.equal((await call(['stats', docs, '--trend', 'week', '--since', 'soon'])).status, 2);
});

test('report --trend adds an SVG chart of words and docs with its table', async () => {
  const r = await call(['report', docs, '--trend', 'week', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const page = r.stdout;
  assert.match(page, /<h2>Growth<\/h2>/);
  assert.match(page, /<svg class="trend"[^>]*role="img"/);
  assert.equal(page.match(/<polyline /g).length, 2);
  assert.equal(page.match(/<tr><th scope="row">/g).length, 5);
  assert.ok(page.includes(`<tr><th scope="row">2026-02-02</th><td>2</td><td>${words(A2, C)}</td><td>1</td>`), page);
  assert.ok(!/<script/i.test(page.slice(page.indexOf('<h2>Growth</h2>'))), 'the chart needs no script');
  const json = JSON.parse((await call(['report', docs, '--trend', 'month', '--json', '--no-config'])).stdout);
  assert.deepEqual(json.trend.map((m) => m.period), ['2026-01', '2026-02']);
  assert.equal((await call(['report', docs, '--trend', 'week', '--markdown'])).status, 2);
});

test('outside git, a bad period and --problems alone exit 2', async () => {
  const lone = path.join(tmp, 'lone');
  fs.mkdirSync(lone);
  fs.writeFileSync(path.join(lone, 'a.json'), JSON.stringify(A));
  const r = await call(['stats', lone, '--trend', 'week']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository/);
  assert.equal((await call(['report', lone, '--trend', 'week', '--no-config'])).status, 2);
  assert.equal((await call(['stats', docs, '--trend', 'day'])).status, 2);
  assert.equal((await call(['stats', docs, '--problems'])).status, 2);
  assert.equal((await call(['stats', docs, '--trend', 'week', '--csv'])).status, 2);
});
