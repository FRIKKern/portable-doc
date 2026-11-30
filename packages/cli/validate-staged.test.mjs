// SPDX-License-Identifier: Apache-2.0
// validate --staged checks what git will commit: the index version of each staged
// .json doc, not the working copy; unstaged docs are not checked.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-staged-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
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
  const validate = (...args) => spawnSync(process.execPath, [bin, 'validate', '--staged', ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, put, validate };
}

test('a staged invalid doc fails even when its working copy is valid', () => {
  const { git, put, validate } = repo();
  put('docs/a.json', invalid);
  git('add', 'docs/a.json');
  put('docs/a.json', valid);
  const r = validate();
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: unknown_block_type at \/blocks\/0\/type/m);
});

test('an unstaged invalid doc is not checked; a staged valid one is', () => {
  const { git, put, validate } = repo();
  put('docs/good.json', valid);
  git('add', 'docs/good.json');
  put('docs/loose.json', invalid);
  const r = validate();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/good.json: ok\n');
});

test('a pathspec limits what is checked', () => {
  const { git, put, validate } = repo();
  put('docs/good.json', valid);
  put('other/bad.json', invalid);
  git('add', '.');
  const r = validate('--', 'docs/*.json');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/good.json: ok\n');
});

test('nothing staged prints nothing and exits 0', () => {
  const { put, validate } = repo();
  put('docs/loose.json', invalid);
  const r = validate();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('outside a git checkout it exits 2 with plain words', () => {
  const dir = path.join(tmp, 'plain');
  fs.mkdirSync(dir);
  const r = spawnSync(process.execPath, [bin, 'validate', '--staged'], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--staged needs a git checkout/);
});
