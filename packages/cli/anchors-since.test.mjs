// SPDX-License-Identifier: Apache-2.0
// anchors lists the names a #link can reach in a doc; --since <ref> names each one removed since a git
// commit, with its likely new name, so published links do not break unnoticed. Each repo is a throwaway.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that anchors spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['anchors', ...args], io);
  return r;
}

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (id, text) => ({ id, type: 'paragraph', text });
const guide = (install, withIntro) => ({ blocks: [...(withIntro ? [para('intro', 'Welcome.')] : []), heading(install), para('steps', 'Run npm install.')] });
// Laid out over lines, as git's rename detection compares a doc line by line.
const put = (file, doc) => fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
let n = 0;

/** A repo with docs/guide.json (heading Install, block intro) committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  const file = path.join(dir, 'docs', 'guide.json');
  put(file, guide('Install', true));
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  return { dir, file, git };
}

test('anchors on a clean tree lists each heading anchor and block id, and --since HEAD finds none removed', async () => {
  const { file } = repo();
  const r = await call([file]);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  assert.equal(r.stdout, `${file}: #intro\n${file}: #install (Install)\n${file}: #steps\n`);
  const json = JSON.parse((await call([file, '--json'])).stdout);
  assert.deepEqual(json, [{ file, anchors: [{ anchor: 'intro', heading: null }, { anchor: 'install', heading: 'Install' }, { anchor: 'steps', heading: null }] }]);
  const since = await call([file, '--since', 'HEAD', '--check']);
  assert.deepEqual([since.status, since.stdout], [0, 'no anchor removed since HEAD\n']);
});

test('--since HEAD names #install, closest #installation, and intro as removed; --check exits 1', async () => {
  const { dir, file } = repo();
  put(file, guide('Installation', false));
  const r = await call([path.join(dir, 'docs'), '--since', 'HEAD']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${file}: #intro removed\n${file}: #install removed (was Install), closest now #installation\n`);
  const json = JSON.parse((await call([file, '--since=HEAD', '--json'])).stdout);
  assert.deepEqual(json, [{ file, removed: [{ anchor: 'intro', was: null, closest: null }, { anchor: 'install', was: 'Install', closest: 'installation' }] }]);
  assert.equal((await call([file, '--since', 'HEAD', '--check'])).status, 1);
});

test('a doc moved with git mv is compared under its new name; one deleted is named with all it held', async () => {
  const { dir, git } = repo();
  git('mv', 'docs/guide.json', 'docs/start.json');
  const moved = path.join(dir, 'docs', 'start.json');
  put(moved, guide('Installation', true));
  const r = await call([moved, '--since', 'HEAD', '--json']);
  assert.deepEqual(JSON.parse(r.stdout), [{ file: moved, from: 'docs/guide.json', removed: [{ anchor: 'install', was: 'Install', closest: 'installation' }] }]);
  git('rm', '-q', '-f', 'docs/start.json');
  put(path.join(dir, 'docs', 'other.json'), [para('kept', 'Kept.')]);
  const gone = await call([path.join(dir, 'docs'), '--since', 'HEAD', '--check']);
  assert.equal(gone.status, 1, gone.stderr);
  const was = path.join(dir, 'docs', 'guide.json');
  assert.equal(gone.stdout, `${was}: deleted since HEAD\n${was}: #intro removed\n${was}: #install removed (was Install)\n${was}: #steps removed\n`);
});

test('--since with an unknown ref, or --check without --since, exits 2', async () => {
  const { file } = repo();
  const r = await call([file, '--since', 'no-such-ref']);
  assert.deepEqual([r.status, r.stderr], [2, 'portable-doc anchors: --since no-such-ref: no such commit in this repository\n']);
  assert.equal((await call([file, '--check'])).status, 2);
});
