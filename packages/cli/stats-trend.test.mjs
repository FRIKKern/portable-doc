// SPDX-License-Identifier: Apache-2.0
// stats --trend reads a docs folder from git at each week's or month's end; report --trend draws it.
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

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (text) => ({ type: 'paragraph', text });
const linkTo = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const A1 = { title: 'A', blocks: [heading('Alpha'), para('One two three.')] };
const A2 = { title: 'A', blocks: [heading('Alpha'), para('One two three.'), heading('More'), para('Four five six seven.')] };
const B = { title: 'B', blocks: [heading('Beta'), linkTo('./missing.json')] };
const C = { title: 'C', blocks: [heading('Gamma'), para('Eight nine.')] };
const words = (...docs) => docs.reduce((n, d) => n + stats(d).words, 0);

// Five weeks from Monday 2026-01-05, one commit each Wednesday: a added, b added, a grown, b removed, c added.
const repo = path.join(tmp, 'repo');
const docs = path.join(repo, 'docs');
fs.mkdirSync(docs, { recursive: true });
const git = (date, ...args) => execFileSync('git', ['-C', repo, ...args], { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
const put = (name, doc) => fs.writeFileSync(path.join(docs, name), `${JSON.stringify(doc, null, 2)}\n`);
git('2026-01-07T12:00:00Z', 'init', '-q');
const commit = (date, change) => {
  change();
  git(date, 'add', '-A');
  git(date, 'commit', '-q', '-m', date);
};
commit('2026-01-07T12:00:00Z', () => {
  put('a.json', A1);
  fs.writeFileSync(path.join(repo, 'notes.txt'), 'not a doc\n');
});
commit('2026-01-14T12:00:00Z', () => put('b.json', B));
commit('2026-01-21T12:00:00Z', () => put('a.json', A2));
commit('2026-01-28T12:00:00Z', () => fs.rmSync(path.join(docs, 'b.json')));
commit('2026-02-04T12:00:00Z', () => put('c.json', C));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('stats --trend week gives one row per week with the docs and words at its last commit', async () => {
  const r = await call(['stats', docs, '--trend', 'week', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => x.period), ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02']);
  assert.deepEqual(rows.map((x) => x.docs), [1, 2, 2, 1, 2]);
  assert.deepEqual(rows.map((x) => x.words), [words(A1), words(A1, B), words(A2, B), words(A2), words(A2, C)]);
  assert.deepEqual(rows.map((x) => x.sections), [1, 2, 3, 2, 3]);
  assert.ok(rows.every((x) => x.problems === null));
  const text = await call(['stats', docs, '--trend', 'week']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.match(lines[0], /^period\s+docs\s+words\s+sections$/);
  assert.equal(lines.length, 6);
  assert.match(lines[2], new RegExp(`^2026-01-12\\s+2\\s+${words(A1, B)}\\s+2$`));
});

test('--problems counts check problems per week by check; the dead link lives while b.json does', async () => {
  const r = await call(['stats', docs, '--trend', 'week', '--problems', '--json', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  for (const x of rows) assert.deepEqual(Object.keys(x.problems), ['validate', 'lint', 'links']);
  assert.deepEqual(rows.map((x) => x.problems.links), [0, 1, 1, 0, 0]);
  assert.deepEqual(rows.map((x) => x.problems.validate), [0, 0, 0, 0, 0]);
  const text = await call(['stats', docs, '--trend', 'week', '--problems', '--no-config']);
  assert.match(text.stdout.split('\n')[0], /sections\s+validate\s+lint\s+links$/);
});

test('--since starts at the week that holds the date, and --trend month gives one row a month', async () => {
  const since = JSON.parse((await call(['stats', docs, '--trend', 'week', '--since', '2026-01-21', '--json'])).stdout);
  assert.deepEqual(since.map((x) => x.period), ['2026-01-19', '2026-01-26', '2026-02-02']);
  const month = JSON.parse((await call(['stats', docs, '--trend', 'month', '--json'])).stdout);
  assert.deepEqual(month.map((x) => [x.period, x.docs]), [['2026-01', 1], ['2026-02', 2]]);
});

test('report --trend adds the SVG chart of words and docs and a table of every week', async () => {
  const out = path.join(tmp, 'report.html');
  const r = await call(['report', docs, '--trend', 'week', '--no-config', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /<h2>Growth<\/h2>/);
  assert.match(page, /<svg class="trend-chart"[^>]*role="img"/);
  assert.match(page, /<polyline class="words"[^>]*points="(?:[\d.]+,[\d.]+ ){4}[\d.]+,[\d.]+"/);
  assert.match(page, /<polyline class="docs"/);
  assert.equal(page.match(/<tr><th scope="row">2026-\d\d-\d\d<\/th>/g).length, 5);
  assert.ok(page.includes(`<tr><th scope="row">2026-01-12</th><td>2</td><td>${words(A1, B)}</td><td>2</td><td>`));
  // The chart is drawn with no script: the page keeps only the theme script its policy allows.
  assert.ok(!page.slice(page.indexOf('<h2>Growth</h2>')).includes('<script'));
  assert.equal(page.split('<script').length, 2);
  const json = JSON.parse((await call(['report', docs, '--trend', 'week', '--no-config', '--json'])).stdout);
  assert.deepEqual(json.trend.map((x) => x.docs), [1, 2, 2, 1, 2]);
  assert.equal((await call(['report', docs, '--trend', 'week', '--markdown', '--no-config'])).status, 2);
});

test('outside git, a bad period, or --problems or --since date misused exit 2', async () => {
  const lone = path.join(tmp, 'lone');
  fs.mkdirSync(lone);
  fs.writeFileSync(path.join(lone, 'x.json'), JSON.stringify(A1));
  const outside = await call(['stats', lone, '--trend', 'week']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /git/);
  assert.equal((await call(['stats', docs, '--trend', 'day'])).status, 2);
  assert.equal((await call(['stats', docs, '--problems'])).status, 2);
  assert.equal((await call(['stats', docs, '--trend', 'week', '--since', 'HEAD~1'])).status, 2);
  assert.equal((await call(['stats', docs, '--trend', 'week', '--csv'])).status, 2);
  assert.equal((await call(['report', lone, '--trend', 'week', '--no-config'])).status, 2);
});
