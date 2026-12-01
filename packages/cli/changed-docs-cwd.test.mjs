// SPDX-License-Identifier: Apache-2.0
// validate --staged and --since name each doc from the current folder, as a plain validate does:
// from docs/ a staged docs/bad.json is "bad.json", from the top of the checkout "docs/bad.json".
// Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const home = process.cwd();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cwd-')));
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// The git that validate spawns inherits these: no user or system config, and no checkout above tmp.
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

const valid = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] });
const invalid = JSON.stringify({ blocks: [{ type: 'nope' }] });
let n = 0;

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  process.chdir(dir);
  try {
    r.status = await main(['validate', ...args], io);
  } finally {
    process.chdir(home);
  }
  return r;
}

/** A repo with docs/good.json (valid) committed and a docs/ folder to run from. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'docs', 'good.json'), valid);
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  return { dir, docs: path.join(dir, 'docs'), git };
}

test('--staged from a subfolder names the doc from there, and from the top as before', async () => {
  const { dir, docs, git } = repo();
  fs.writeFileSync(path.join(docs, 'bad.json'), invalid);
  fs.writeFileSync(path.join(dir, 'top.json'), valid);
  git('add', '.');

  const here = await call(docs, ['--staged']);
  assert.equal(here.status, 1, here.stderr);
  const lines = here.stdout.trimEnd().split('\n');
  assert.match(lines[0], /^bad\.json: unknown_block_type at \/blocks\/0\/type/);
  assert.equal(lines[1], '../top.json: ok');

  const top = await call(dir, ['--staged']);
  assert.equal(top.status, 1, top.stderr);
  assert.match(top.stdout, /^docs\/bad\.json: unknown_block_type at \/blocks\/0\/type/);
  assert.match(top.stdout, /^top\.json: ok$/m);
});

test('--staged --json and --github carry the same names', async () => {
  const { dir, docs, git } = repo();
  fs.writeFileSync(path.join(docs, 'bad.json'), invalid);
  git('add', '.');

  const json = await call(docs, ['--staged', '--json']);
  assert.deepEqual(JSON.parse(json.stdout).files.map((f) => f.file), ['bad.json']);

  const github = await call(dir, ['--staged', '--github']);
  assert.match(github.stdout, /^::error file=docs\/bad\.json,title=unknown_block_type::/m);
});

test('--since HEAD with an uncommitted edit names the doc from the current folder', async () => {
  const { dir, docs } = repo();
  fs.writeFileSync(path.join(docs, 'good.json'), invalid);

  const here = await call(docs, ['--since', 'HEAD']);
  assert.equal(here.status, 1, here.stderr);
  assert.match(here.stdout, /^good\.json: unknown_block_type at \/blocks\/0\/type/);

  const top = await call(dir, ['--since', 'HEAD', '--json']);
  assert.deepEqual(JSON.parse(top.stdout).files.map((f) => f.file), ['docs/good.json']);
});
