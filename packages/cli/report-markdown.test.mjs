// SPDX-License-Identifier: Apache-2.0
// report --markdown writes the folder's health as Markdown to paste into a pull request: the totals, a counts
// table, the worst docs as relative links, the dead links and orphans, all escaped; --since lists only changed docs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { LISTED, reportMarkdown } from './report-markdown.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-md-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (content) => ({ type: 'paragraph', content });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const write = (name, doc) => fs.writeFileSync(path.join(docs, name), `${JSON.stringify(doc, null, 2)}\n`);
// home links to guide and to a missing page; guide (its title holding | and `) links home; lone is invalid and an orphan.
write('home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
write('guide.json', { title: 'Pipes | and `ticks`', blocks: [para([link('./home.json', 'home')])] });
write('lone.json', { title: 'Lone', blocks: [{ type: 'nope' }, { type: 'nope' }, { type: 'nope' }] });

test('--markdown gives the totals, a counts table, the invalid doc first, the dead link and the orphan', async () => {
  const out = path.join(tmp, 'report.md');
  const r = await call(['report', docs, '--markdown', '-o', out, '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(out, 'utf8');
  const data = JSON.parse((await call(['report', docs, '--json', '--no-config'])).stdout);
  const total = Object.values(data.summary.problems).reduce((a, b) => a + b, 0);
  assert.ok(text.startsWith(`# Docs report\n\n3 docs, ${total} problems, 1 orphan, 1 dead link.\n`), text);
  assert.ok(text.includes('| Check | Problems |\n|---|---:|\n'), text);
  for (const [check, n] of Object.entries(data.summary.problems)) assert.ok(text.includes(`| ${check} | ${n} |\n`), `${check} ${n}\n${text}`);
  const rows = text.split('\n').filter((l) => l.startsWith('| ['));
  assert.match(rows[0], /^\| \[[^\]]*lone\.json\]\(docs\/lone\.json\) \| Lone \| 0 \| \d+ \|$/, 'the invalid doc leads, linked relative to the -o file');
  assert.ok(rows.some((l) => l.includes('(docs/home.json)')), text);
  assert.match(text, /## Dead links\n\n- \[[^\]]*home\.json\]\(docs\/home\.json\) at \/blocks\/0: \.\/gone\.json is not there\n/);
  assert.match(text, /## Orphans\n\n- \[[^\]]*lone\.json\]\(docs\/lone\.json\)\n/);
});

test('a title holding | and ` is escaped, so the table keeps its columns', () => {
  const data = { summary: { docs: 1, problems: { lint: 1 }, orphans: 0, deadLinks: 0 }, docs: [{ file: 'a (1).json', title: 'Pipes | and `ticks`', words: 3, problems: [{}] }], deadLinks: [], orphans: [] };
  const text = reportMarkdown(data, { files: new Map([['a (1).json', 'a (1).json']]), base: process.cwd() });
  assert.ok(text.includes('| [a \\(1\\).json](a%20%281%29.json) | Pipes \\| and \\`ticks\\` | 3 | 1 |\n'), text);
});

test('dead links and orphans past 50 end on an "and N more" line', () => {
  const names = Array.from({ length: LISTED + 7 }, (_, i) => `d${i}.json`);
  const data = { summary: { docs: names.length, problems: {}, orphans: names.length, deadLinks: 0 }, docs: [], deadLinks: [], orphans: names };
  const text = reportMarkdown(data);
  assert.equal(text.split('\n').filter((l) => l.startsWith('- [')).length, LISTED);
  assert.ok(text.endsWith('\nand 7 more\n'), text);
});

test('--since HEAD lists only the docs changed since the commit; the totals still count them all', async () => {
  const git = (...args) => execFileSync('git', ['-C', tmp, ...args]);
  git('init', '-q');
  git('add', 'docs');
  git('commit', '-q', '-m', 'Add the docs');
  write('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home'), { type: 'text', value: ' or ' }, link('./lost.json', 'a lost page')])] });
  const here = process.cwd();
  process.chdir(tmp);
  try {
    const r = await call(['report', 'docs', '--markdown', '--since', 'HEAD', '--no-config']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^# Docs report\n\n3 docs, \d+ problems, 1 orphan, 2 dead links\.\n\nListed below: only the 1 doc changed since the given ref\.\n/);
    const rows = r.stdout.split('\n').filter((l) => l.startsWith('| ['));
    assert.deepEqual(rows.map((l) => l.match(/\]\(([^)]*)\)/)[1]), ['docs/guide.json']);
    assert.match(r.stdout, /## Dead links\n\n- \[docs\/guide\.json\]\(docs\/guide\.json\) at \/blocks\/0: \.\/lost\.json is not there\n\n## Orphans\n\nNo orphans/);
    const bad = await call(['report', 'docs', '--since', 'HEAD', '--no-config']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /--since goes with --markdown/);
  } finally {
    process.chdir(here);
  }
});

test('--json and --markdown cannot go together', async () => {
  const r = await call(['report', docs, '--json', '--markdown', '--no-config']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--json and --markdown cannot be used together/);
});
