// SPDX-License-Identifier: Apache-2.0
// report --markdown writes the folder's health as escaped Markdown; --since lists only the docs changed since a ref.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { md } from './check-markdown.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-markdown-')));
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
const write = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

// A doc's name as the report links it: escaped text, each path part percent-encoded.
const linked = (file) => `[${md(file)}](${file.split(/[\\/]/).map(encodeURIComponent).join('/')})`;

// home links to guide and to a missing page; guide links home; lone is invalid six times over, unlinked and has a title with | and `.
function folder(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  write(dir, 'home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
  write(dir, 'guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home')])] });
  write(dir, 'lone.json', { title: 'a | b `c`', blocks: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => ({ type: `nope-${n}` })) });
  return dir;
}

test('--markdown writes the totals, a counts table, the invalid doc first, the dead link and the orphan', async () => {
  const dir = folder('all');
  const r = await call(['report', dir, '--markdown', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  const data = JSON.parse((await call(['report', dir, '--json', '--no-config'])).stdout);
  const total = Object.values(data.summary.problems).reduce((a, b) => a + b, 0);
  assert.ok(out.startsWith(`# Docs report\n\n3 docs; ${total} problems; 1 orphan; 1 dead link\n`), out);
  assert.match(out, /## Problems by check\n\n\| Check \| Problems \|\n\| --- \| ---: \|\n/);
  for (const [check, n] of Object.entries(data.summary.problems)) assert.ok(out.includes(`| ${check} | ${n} |\n`), check);
  const worst = out.split('## Docs with the most problems\n\n')[1].split('\n## ')[0].split('\n');
  assert.equal(worst[0], '| File | Title | Words | Problems |');
  const lone = linked(path.join(dir, 'lone.json'));
  assert.ok(worst[2].startsWith(`| ${lone} | a \\| b \\\`c\\\` | 0 | `), worst[2]);
  assert.ok(out.includes(`## Dead links\n\n- ${linked(path.join(dir, 'home.json'))} at /blocks/0: `), out);
  assert.ok(out.includes(`## Orphans\n\n- ${lone}\n`), out);
});

test('--markdown --since HEAD lists only the docs changed since; --since alone and with --json are usage errors', async () => {
  const dir = folder('repo');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'Add the docs');
  write(dir, 'guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home'), { type: 'text', value: ' again' }])] });
  const was = process.cwd();
  process.chdir(dir);
  try {
    const r = await call(['report', '.', '--markdown', '--since', 'HEAD', '--no-config']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^# Docs report\n\n1 doc changed since HEAD of 3; \d+ problems?; 0 orphans; 0 dead links\n/);
    assert.ok(!r.stdout.includes('lone.json') && !r.stdout.includes('home.json'), r.stdout);
    assert.match(r.stdout, /## Dead links\n\nNo dead links\.\n\n## Orphans\n\nNo orphans/);
    assert.equal((await call(['report', '.', '--since', 'HEAD'])).status, 2);
    assert.equal((await call(['report', '.', '--markdown', '--json'])).status, 2);
    const bad = await call(['report', '.', '--markdown', '--since', 'no-such-ref', '--no-config']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /no such commit/);
  } finally {
    process.chdir(was);
  }
});
