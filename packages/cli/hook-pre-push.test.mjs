// SPDX-License-Identifier: Apache-2.0
// hook install --pre-push puts a pre-push hook that runs check --since on what a push carries: a push with an invalid
// doc is refused with check's message, a fixed one goes through, a new branch is checked against its merge base, and
// status names both hooks.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PUSH_BEGIN, PUSH_END } from './commands/hook.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-pre-push-')));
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

/** A checkout on main with one valid doc pushed to a bare remote, origin, before any hook. */
function repo() {
  const dir = path.join(tmp, `repo-${n}`);
  const remote = path.join(tmp, `remote-${n++}.git`);
  execFileSync('git', ['init', '-q', '--bare', remote], { env });
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  git('remote', 'add', 'origin', remote);
  const hook = (...args) => spawnSync(process.execPath, [bin, 'hook', ...args], { cwd: dir, env, encoding: 'utf8' });
  const commit = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
    git('add', rel);
    git('commit', '-q', '-m', `add ${rel}`);
  };
  const push = (...args) => spawnSync('git', ['-C', dir, 'push', '-q', 'origin', ...args], { env, encoding: 'utf8' });
  commit('docs/start.json', valid);
  assert.equal(push('main').status, 0);
  git('fetch', '-q', 'origin');
  return { dir, git, hook, commit, push, file: path.join(dir, '.git', 'hooks', 'pre-push') };
}

test('install --pre-push writes a hook that refuses a push of a broken doc with check\'s message and lets the fix through', () => {
  const { hook, commit, push, file } = repo();
  const r = hook('install', '--pre-push');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed: .git/hooks/pre-push\n');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith('#!/bin/sh\n') && text.includes(PUSH_BEGIN) && text.includes(PUSH_END) && text.includes('npx portable-doc check --since'), text);
  assert.ok(fs.statSync(file).mode & 0o100, 'the hook is executable');
  assert.equal(hook('install', '--pre-push').stdout, 'already installed: .git/hooks/pre-push\n');

  commit('docs/bad.json', invalid);
  const refused = push('main');
  assert.notEqual(refused.status, 0, 'the push of a broken doc is refused');
  assert.match(refused.stdout + refused.stderr, /docs\/bad\.json: validate unknown_block_type at \/blocks\/0\/type/);
  assert.doesNotMatch(refused.stdout + refused.stderr, /docs\/start\.json/, 'a doc the remote already has is not checked again');

  commit('docs/bad.json', valid);
  const through = push('main');
  assert.equal(through.status, 0, through.stdout + through.stderr);
});

test('a new branch is checked against its merge base with the remote default branch', () => {
  const { git, hook, commit, push } = repo();
  assert.equal(hook('install', '--pre-push').status, 0);
  git('switch', '-q', '-c', 'notes');
  commit('docs/notes.json', invalid);
  const refused = push('notes');
  assert.notEqual(refused.status, 0, 'the new branch with a broken doc is refused');
  assert.match(refused.stdout + refused.stderr, /docs\/notes\.json: validate unknown_block_type/);
  assert.doesNotMatch(refused.stdout + refused.stderr, /docs\/start\.json/);
  commit('docs/notes.json', valid);
  const through = push('notes');
  assert.equal(through.status, 0, through.stdout + through.stderr);
});

test('status names both hooks; --pre-push acts on the pre-push hook only, keeping one not ours unless --append', () => {
  const { hook, file } = repo();
  const foreign = '#!/bin/sh\necho their check\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, foreign, { mode: 0o755 });
  assert.equal(hook('status').stdout, 'not installed: .git/hooks/pre-commit\nforeign: .git/hooks/pre-push\n');
  const refused = hook('install', '--pre-push');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /is a pre-push hook that is not ours; left alone\. Add --append/);
  assert.equal(hook('install', '--pre-push', '--append').status, 0);
  assert.ok(fs.readFileSync(file, 'utf8').startsWith(foreign));

  assert.equal(hook('install').status, 0);
  const both = hook('status');
  assert.equal(both.status, 0);
  assert.equal(both.stdout, 'installed: .git/hooks/pre-commit\ninstalled: .git/hooks/pre-push\n');
  assert.equal(hook('status', '--pre-push').stdout, 'installed: .git/hooks/pre-push\n');

  assert.equal(hook('uninstall', '--pre-push').stdout, 'removed our lines, kept the rest: .git/hooks/pre-push\n');
  assert.equal(fs.readFileSync(file, 'utf8'), foreign);
  assert.equal(hook('status', '--pre-push').status, 1);
  assert.equal(hook('status').stdout, 'installed: .git/hooks/pre-commit\nforeign: .git/hooks/pre-push\n');
  assert.equal(hook('install', '--pre-push', '--check').status, 2, '--check sets the pre-commit hook only');
});
