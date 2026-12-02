// SPDX-License-Identifier: Apache-2.0
// anchors lists a doc's #anchors, and with --since <ref> names the ones lost since a git commit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-since-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (id, text) => ({ id, type: 'paragraph', text });
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), para('intro', 'Read this first.'), heading('Install'), para('p1', 'Run npm install.')] };
const TIDES = { title: 'Tides', blocks: [heading('Tides'), para('noon', 'High water at noon.')] };

let n = 0;
/** A fresh repository with guide.json and tides.json committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  put(dir, 'guide.json', GUIDE);
  put(dir, 'tides.json', TIDES);
  git('add', '.');
  git('commit', '-q', '-m', 'Add the docs');
  return { dir, git };
}
const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('anchors on a clean tree lists each heading anchor and block id', async () => {
  const { dir } = repo();
  const r = await call(['anchors', path.join(dir, 'guide.json')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /#guide {2}Guide\n {2}#install {2}Install\n {2}#intro {2}\(paragraph\)\n {2}#p1 {2}\(paragraph\)\n$/);
  const [doc] = JSON.parse((await call(['anchors', path.join(dir, 'guide.json'), '--json'])).stdout);
  assert.deepEqual(doc.anchors.map((a) => a.anchor), ['guide', 'install', 'intro', 'p1']);
  const clean = await call(['anchors', dir, '--since', 'HEAD', '--check']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /^no anchor removed since HEAD in 2 docs\n$/);
});

test('--since names a renamed heading with its likely new anchor and a removed id; --check exits 1', async () => {
  const { dir } = repo();
  put(dir, 'guide.json', { ...GUIDE, blocks: [heading('Guide'), heading('Installation'), para('p1', 'Run npm install.')] });
  const r = await call(['anchors', dir, '--since', 'HEAD']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guide\.json: #install removed \(was "Install"\), likely now #installation\n/);
  assert.match(r.stdout, /guide\.json: #intro removed\n/);
  assert.doesNotMatch(r.stdout, /tides/);
  assert.equal((await call(['anchors', dir, '--since', 'HEAD', '--check'])).status, 1);
  const json = JSON.parse((await call(['anchors', dir, '--since', 'HEAD', '--json'])).stdout);
  assert.deepEqual(json.map((d) => ({ ...d, file: path.basename(d.file) })), [
    { file: 'guide.json', removed: [{ anchor: 'install', was: 'Install', closest: 'installation' }, { anchor: 'intro', was: null, closest: null }] },
  ]);
});

test('a doc moved with git mv is compared under its new name, and a deleted doc loses all its anchors', async () => {
  const { dir, git } = repo();
  git('mv', 'guide.json', 'start.json');
  git('rm', '-q', 'tides.json');
  const r = await call(['anchors', dir, '--since', 'HEAD', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout).map((d) => ({ ...d, file: path.basename(d.file) }));
  assert.deepEqual(json, [{ file: 'tides.json', deleted: true, removed: [{ anchor: 'tides', was: 'Tides', closest: null }, { anchor: 'noon', was: null, closest: null }] }]);
  const check = await call(['anchors', dir, '--since', 'HEAD', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /tides\.json: deleted since HEAD\n.*tides\.json: #tides removed \(was "Tides"\)\n/s);
});

test('--since outside a git repository or with an unknown ref, and --check alone, exit 2', async () => {
  const outside = path.join(tmp, 'plain');
  fs.mkdirSync(outside);
  put(outside, 'guide.json', GUIDE);
  assert.match((await call(['anchors', outside, '--since', 'HEAD'])).stderr, /not in a git repository/);
  const { dir } = repo();
  const r = await call(['anchors', dir, '--since', 'no-such-ref']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no such commit/);
  assert.equal((await call(['anchors', dir, '--check'])).status, 2);
});

test('--since names every anchor lost from a doc of 3,000 renamed 400-character headings in under 2 seconds', async () => {
  const { dir, git } = repo();
  const long = (word, i) => `${word} ${i} ${'tide '.repeat(80)}`.slice(0, 400);
  put(dir, 'reference.json', { title: 'Reference', blocks: Array.from({ length: 3000 }, (_, i) => heading(long('Section', i))) });
  git('add', '.');
  git('commit', '-q', '-m', 'Add the reference');
  // Every heading renamed and moved, so no new heading stands where an old one stood.
  const blank = Array.from({ length: 3000 }, () => ({ type: 'paragraph', text: 'Note.' }));
  put(dir, 'reference.json', { title: 'Reference', blocks: [...blank, ...Array.from({ length: 3000 }, (_, i) => heading(long('Part', i)))] });
  // CPU time of this process: the guesses run here, git in its own children.
  const started = process.cpuUsage();
  const r = await call(['anchors', path.join(dir, 'reference.json'), '--since', 'HEAD', '--json']);
  const { user, system } = process.cpuUsage(started);
  assert.equal(r.status, 0, r.stderr);
  withinBudget(2000, user + system, 'anchors --since');
  const [doc] = JSON.parse(r.stdout);
  assert.equal(doc.removed.length, 3000);
  assert.ok(doc.removed.every((d, i) => d.anchor.startsWith(`section-${i}-tide`) && d.was === long('Section', i).trim()));
  assert.equal(doc.removed.at(-1).closest, null);
});
