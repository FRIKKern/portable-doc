// SPDX-License-Identifier: Apache-2.0
// format and toc take --staged and --since as validate does, picking docs with the same git helper;
// hook install --format puts format --check --staged and toc --check --staged in the pre-commit hook.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-format-staged-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
const doc = { blocks: [{ type: 'paragraph', text: 'Hello.' }] };
const tidy = `${JSON.stringify(doc, null, 2)}\n`;
const messy = JSON.stringify(doc);
const tocDoc = (items) => `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Intro' }, { type: 'toc', items }] }, null, 2)}\n`;
const currentToc = tocDoc([{ text: 'Intro', level: 1, anchor: 'intro' }]);
const staleToc = tocDoc([]);
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => spawnSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  execFileSync('git', ['-C', dir, 'init', '-q'], { env });
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, put, cli };
}

test('format --check --staged names only the staged doc laid out wrong, read from the index', () => {
  const { git, put, cli } = repo();
  put('docs/staged.json', messy);
  git('add', 'docs/staged.json');
  put('docs/staged.json', tidy); // the working copy is fine; the commit would not be
  put('docs/loose.json', messy); // not staged, so not checked
  const r = cli('format', '--check', '--staged');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/staged\.json: not formatted\n/);
  assert.doesNotMatch(r.stdout, /loose/);
});

test('format --check --staged with nothing staged prints nothing and exits 0', () => {
  const { put, cli } = repo();
  put('docs/loose.json', messy);
  const r = cli('format', '--check', '--staged');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('format --write --staged rewrites the working copy and says to add it again', () => {
  const { dir, git, put, cli } = repo();
  put('docs/a.json', messy);
  git('add', 'docs/a.json');
  const r = cli('format', '--write', '--staged');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/a.json: formatted; git add it to commit the change\n');
  assert.equal(fs.readFileSync(path.join(dir, 'docs/a.json'), 'utf8'), tidy);
  assert.equal(git('show', ':docs/a.json').stdout, messy);
});

test('format and toc refuse --staged without --check or --write, and with --since', () => {
  const { cli } = repo();
  assert.equal(cli('format', '--staged').status, 2);
  assert.equal(cli('toc', '--staged').status, 2);
  assert.equal(cli('format', '--check', '--staged', '--since', 'HEAD').status, 2);
});

test('format --since outside a git checkout exits 2', () => {
  const dir = path.join(tmp, 'plain');
  fs.mkdirSync(dir);
  const r = spawnSync(process.execPath, [bin, 'format', '--check', '--since', 'HEAD'], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since needs a git checkout/);
});

test('toc --check --since HEAD names a doc with a stale toc changed since HEAD, not the current one', () => {
  const { git, put, cli } = repo();
  put('docs/guide.json', currentToc);
  put('docs/other.json', currentToc);
  git('add', '.');
  assert.equal(git('commit', '-q', '-m', 'docs').status, 0);
  put('docs/guide.json', staleToc);
  put('docs/plain.json', tidy); // changed but has no toc block: left alone
  git('add', 'docs/plain.json');
  const r = cli('toc', '--check', '--since', 'HEAD');
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, 'docs/guide.json: toc out of date at /blocks/1; run portable-doc toc --write\n');
});

test('toc --check --staged reads the index; --write --staged fixes the working copy', () => {
  const { dir, git, put, cli } = repo();
  put('docs/guide.json', staleToc);
  git('add', 'docs/guide.json');
  assert.equal(cli('toc', '--check', '--staged').status, 1);
  const w = cli('toc', '--write', '--staged');
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stdout, /^docs\/guide\.json: wrote the toc at \/blocks\/1; git add it to commit the change\n$/);
  assert.equal(fs.readFileSync(path.join(dir, 'docs/guide.json'), 'utf8'), currentToc);
  assert.equal(cli('toc', '--check', '--staged').status, 1, 'the index still holds the stale toc');
  git('add', 'docs/guide.json');
  assert.equal(cli('toc', '--check', '--staged').status, 0);
});

test('hook install --format writes a hook that runs both and refuses the commit', () => {
  const { dir, git, put, cli } = repo();
  const r = cli('hook', 'install', '--format');
  assert.equal(r.status, 0, r.stderr);
  const hook = fs.readFileSync(path.join(dir, '.git/hooks/pre-commit'), 'utf8');
  assert.match(hook, /npx portable-doc validate --staged \|\| exit \$\?\nnpx portable-doc format --check --staged \|\| exit \$\?\nnpx portable-doc toc --check --staged \|\| exit \$\?\n/);
  assert.equal(cli('hook', 'status').status, 0);
  assert.equal(cli('hook', 'status', '--format').status, 2);

  // Run the hook with npx standing for this checkout's CLI, so no install or network is needed.
  const shim = path.join(tmp, `shim-${n}`);
  fs.mkdirSync(shim);
  fs.writeFileSync(path.join(shim, 'npx'), `#!/bin/sh\nshift\nexec "${process.execPath}" "${bin}" "$@"\n`, { mode: 0o755 });
  const hookEnv = { ...env, PATH: `${shim}${path.delimiter}${process.env.PATH}` };
  const commit = () => spawnSync('git', ['-C', dir, 'commit', '-q', '-m', 'docs'], { env: hookEnv, encoding: 'utf8' });

  put('docs/a.json', messy);
  git('add', 'docs/a.json');
  const refused = commit();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /docs\/a\.json: not formatted/);

  put('docs/a.json', staleToc);
  git('add', 'docs/a.json');
  const stale = commit();
  assert.notEqual(stale.status, 0);
  assert.match(stale.stdout + stale.stderr, /docs\/a\.json: toc out of date/);

  put('docs/a.json', currentToc);
  git('add', 'docs/a.json');
  const ok = commit();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
});
