// SPDX-License-Identifier: Apache-2.0
// hook install --new-only: the pre-commit hook runs check --staged --new-since HEAD and the pre-push hook check
// --new-since, so a doc's old lint problem never blocks an edit to it while a problem the edit adds is refused; status
// names the mode, and a repo whose portable-doc.json sets a baseline keeps it. Synthetic docs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-hook-new-only-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The hooks run "npx portable-doc ...": a stand-in npx runs this checkout's CLI, with no network.
const shims = path.join(tmp, 'bin');
fs.mkdirSync(shims);
const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
fs.writeFileSync(path.join(shims, 'npx'), `#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != portable-doc ]; do shift; done\nshift\nexec ${q(process.execPath)} ${q(bin)} "$@"\n`, { mode: 0o755 });

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, PATH: `${shims}${path.delimiter}${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, text) => ({ id, type: 'paragraph', text });
const doc = (blocks) => JSON.stringify({ title: 'Harbour', blocks });
// One old repeated-word problem, at /blocks/0.
const OLD = [para('one', 'Moor the the boat.'), para('two', 'Check the tide.')];
const EDITED = [para('one', 'Moor the the boat.'), para('two', 'Check the tide at dawn.')];
const WORSE = [...EDITED, para('three', 'Coil the the rope.')];
let n = 0;

/** A checkout on main whose committed doc has an old lint problem, pushed to a bare remote, origin, before any hook. */
function repo() {
  const dir = path.join(tmp, `repo-${n}`);
  const remote = path.join(tmp, `remote-${n++}.git`);
  execFileSync('git', ['init', '-q', '--bare', remote], { env });
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  git('remote', 'add', 'origin', remote);
  const hook = (...args) => spawnSync(process.execPath, [bin, 'hook', ...args], { cwd: dir, env, encoding: 'utf8' });
  const put = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
  const commit = (rel, text) => {
    put(rel, text);
    git('add', rel);
    return spawnSync('git', ['-C', dir, 'commit', '-q', '-m', `edit ${rel}`], { env, encoding: 'utf8' });
  };
  const push = (...args) => spawnSync('git', ['-C', dir, 'push', '-q', 'origin', ...args], { env, encoding: 'utf8' });
  assert.equal(commit('docs/a.json', doc(OLD)).status, 0);
  assert.equal(push('main').status, 0);
  git('fetch', '-q', 'origin');
  return { dir, git, hook, put, commit, push };
}

test('the pre-commit hook with --new-only lets an edit past an old problem through and refuses a new one', () => {
  const { dir, git, hook, commit } = repo();
  const r = hook('install', '--new-only');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed (new-only): .git/hooks/pre-commit\n');
  const text = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  assert.match(text, /npx portable-doc check --staged --new-since HEAD/);

  const through = commit('docs/a.json', doc(EDITED));
  assert.equal(through.status, 0, `an edit to a doc with an old problem goes through: ${through.stdout}${through.stderr}`);
  assert.match(git('log', '-1', '--format=%s'), /edit docs\/a\.json/);

  const refused = commit('docs/a.json', doc(WORSE));
  assert.notEqual(refused.status, 0, 'a commit that adds a problem is refused');
  assert.match(refused.stdout + refused.stderr, /docs\/a\.json: lint repeated-word at \/blocks\/2/);
  assert.doesNotMatch(refused.stdout + refused.stderr, /at \/blocks\/0/, 'the old problem is not reported');

  // Without --new-only the same edit would be refused for the old problem.
  assert.equal(hook('uninstall').status, 0);
  assert.equal(hook('install', '--check').status, 0);
  git('restore', '--staged', 'docs/a.json');
  assert.notEqual(commit('docs/a.json', doc([...EDITED, para('four', 'Tie the knot.')])).status, 0);
});

test('the pre-push hook with --new-only refuses only a push that adds a problem, against a bare remote', () => {
  const { hook, commit, push } = repo();
  const r = hook('install', '--pre-push', '--new-only');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed (new-only): .git/hooks/pre-push\n');

  assert.equal(commit('docs/a.json', doc(EDITED)).status, 0);
  const through = push('main');
  assert.equal(through.status, 0, `a push past an old problem goes through: ${through.stdout}${through.stderr}`);

  assert.equal(commit('docs/a.json', doc(WORSE)).status, 0);
  const refused = push('main');
  assert.notEqual(refused.status, 0, 'a push that adds a problem is refused');
  assert.match(refused.stdout + refused.stderr, /docs\/a\.json: lint repeated-word at \/blocks\/2/);
  assert.doesNotMatch(refused.stdout + refused.stderr, /at \/blocks\/0/);
});

test('status names new-only; --new-only goes with install only; a configured baseline is kept', () => {
  const { dir, hook, put } = repo();
  assert.equal(hook('install', '--new-only').status, 0);
  assert.equal(hook('install', '--pre-push', '--new-only').status, 0);
  const s = hook('status');
  assert.equal(s.status, 0);
  assert.equal(s.stdout, 'installed (new-only): .git/hooks/pre-commit\ninstalled (new-only): .git/hooks/pre-push\n');
  assert.equal(hook('status', '--new-only').status, 2);

  assert.equal(hook('uninstall').status, 0);
  put('portable-doc.json', JSON.stringify({ baseline: 'baseline.json' }));
  const kept = hook('install', '--new-only');
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stderr, /portable-doc\.json sets a baseline, so the hook checks against it and --new-only is left out/);
  assert.equal(kept.stdout, 'installed: .git/hooks/pre-commit\n');
  const text = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  assert.match(text, /npx portable-doc check --staged \|\| exit/);
  assert.doesNotMatch(text, /--new-since/);
});
