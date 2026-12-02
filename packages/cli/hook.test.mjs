// SPDX-License-Identifier: Apache-2.0
// hook install puts a pre-commit hook that runs validate --staged where git runs hooks from;
// a hook not ours is left alone or appended to, and uninstall takes out only our lines.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BEGIN, END } from './commands/hook.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-hook-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The hook runs "npx portable-doc ...": a stand-in npx runs this checkout's CLI, with no network.
const shims = path.join(tmp, 'bin');
fs.mkdirSync(shims);
const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
fs.writeFileSync(path.join(shims, 'npx'), `#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != portable-doc ]; do shift; done\nshift\nexec ${q(process.execPath)} ${q(bin)} "$@"\n`, { mode: 0o755 });

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, PATH: `${shims}${path.delimiter}${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });
const valid = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] });
const invalid = JSON.stringify({ blocks: [{ type: 'nope' }] });
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q');
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const hook = (...args) => spawnSync(process.execPath, [bin, 'hook', ...args], { cwd: dir, env, encoding: 'utf8' });
  const commit = (rel, text) => {
    put(rel, text);
    git('add', rel);
    return spawnSync('git', ['-C', dir, 'commit', '-q', '-m', `add ${rel}`], { env, encoding: 'utf8' });
  };
  return { dir, git, put, hook, commit, file: path.join(dir, '.git', 'hooks', 'pre-commit') };
}

test('install writes an executable hook that refuses a commit of a broken doc and lets a valid one through', () => {
  const { hook, commit, file } = repo();
  assert.equal(hook('status').stdout, 'not installed: .git/hooks/pre-commit\n');
  const r = hook('install');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed: .git/hooks/pre-commit\n');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith('#!/bin/sh\n') && text.includes(BEGIN) && text.includes(END) && text.includes('npx portable-doc validate --staged'), text);
  assert.ok(fs.statSync(file).mode & 0o100, 'the hook is executable');
  assert.equal(hook('status').status, 0);
  assert.equal(hook('install').stdout, 'already installed: .git/hooks/pre-commit\n');

  const refused = commit('docs/bad.json', invalid);
  assert.notEqual(refused.status, 0, 'the commit of a broken doc is refused');
  assert.match(refused.stdout + refused.stderr, /docs\/bad\.json: unknown_block_type at \/blocks\/0\/type/);
  const fixed = commit('docs/bad.json', valid);
  assert.equal(fixed.status, 0, fixed.stderr);

  assert.equal(hook('uninstall').stdout, 'removed: .git/hooks/pre-commit\n');
  assert.ok(!fs.existsSync(file), 'nothing else was in it, so the file is gone');
});

test('a foreign hook is left alone, appended to with --append, and kept by uninstall', () => {
  const { hook, file } = repo();
  const foreign = '#!/bin/sh\necho their check\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, foreign, { mode: 0o755 });
  const status = hook('status');
  assert.equal(status.status, 1);
  assert.equal(status.stdout, 'foreign: .git/hooks/pre-commit\n');
  const refused = hook('install');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not ours; left alone\. Add --append/);
  assert.equal(fs.readFileSync(file, 'utf8'), foreign);

  assert.equal(hook('install', '--append').status, 0);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith(foreign) && text.includes(BEGIN), text);
  assert.equal(hook('status').stdout, 'installed: .git/hooks/pre-commit\n');

  const r = hook('uninstall');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'removed our lines, kept the rest: .git/hooks/pre-commit\n');
  assert.equal(fs.readFileSync(file, 'utf8'), foreign);
});

test('core.hooksPath is where the hook goes', () => {
  const { git, hook, commit, dir } = repo();
  git('config', 'core.hooksPath', '.githooks');
  const r = hook('install');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed: .githooks/pre-commit\n');
  assert.ok(fs.existsSync(path.join(dir, '.githooks', 'pre-commit')));
  assert.ok(!fs.existsSync(path.join(dir, '.git', 'hooks', 'pre-commit')));
  assert.notEqual(commit('a.json', invalid).status, 0, 'git runs it from there');
});

test('outside a git checkout it exits 2; a missing or unknown action is a usage error', () => {
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  const r = spawnSync(process.execPath, [bin, 'hook', 'install'], { cwd: plain, env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /needs a git checkout/);
  const { hook } = repo();
  for (const args of [[], ['remove'], ['status', '--append'], ['install', 'extra']]) assert.equal(hook(...args).status, 2, args.join(' '));
});
