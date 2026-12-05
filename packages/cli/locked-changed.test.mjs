// SPDX-License-Identifier: Apache-2.0
// check --locked-changed <ref>: in a temp git repo, a locked block whose content changed since the ref, or that is
// gone, is an error naming the block and its lock reason; unlocking it in the same change says so; re-indenting the
// file is not a change, and an unlocked block's change is not reported. Synthetic docs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-locked-changed-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, value, locked) => ({ id, type: 'paragraph', content: [{ type: 'text', value }], ...(locked ? { locked: true } : {}) });
const terms = 'Refunds are paid within thirty days of the request.';
const blocks = () => [para('intro', 'Welcome to the shop.'), para('terms', terms, true), para('outro', 'Thanks for reading.')];
const doc = (list) => ({ title: 'Policy', meta: { locks: { terms: { reason: 'Legal approved', date: '2026-11-01' } } }, blocks: list });
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (value, indent = 2) => fs.writeFileSync(path.join(dir, 'docs/policy.json'), `${JSON.stringify(value, null, indent)}\n`);
  put(doc(blocks()));
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  const cli = (...args) => spawnSync(process.execPath, [bin, 'check', '--no-config', '--only', 'validate', ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, put, cli };
}

const rows = (r) => {
  assert.notEqual(r.status, 2, r.stdout + r.stderr);
  return JSON.parse(r.stdout).filter((p) => p.check === 'locked');
};

test('a word changed in a locked paragraph is an error naming the block and its reason', () => {
  const { put, cli } = repo();
  const list = blocks();
  list[1] = para('terms', terms.replace('thirty', 'sixty'), true);
  put(doc(list));
  const r = cli('--locked-changed', 'HEAD', 'docs');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /docs\/policy\.json: locked locked-changed at \/blocks\/1: locked paragraph "Refunds are paid within thirty days of the" changed since HEAD; locked because: Legal approved/);
  assert.match(r.stdout, /^locked: 1 problem$/m);
  const json = rows(cli('--locked-changed', 'HEAD', '--json', 'docs'));
  assert.deepEqual(json.map((p) => [p.file, p.rule, p.path]), [['docs/policy.json', 'locked-changed', '/blocks/1']]);
});

test('removing a locked block is an error', () => {
  const { put, cli } = repo();
  put(doc(blocks().filter((b) => b.id !== 'terms')));
  const json = rows(cli('--locked-changed', 'HEAD', '--json', 'docs'));
  assert.equal(json.length, 1);
  assert.equal(json[0].rule, 'locked-removed');
  assert.match(json[0].message, /locked paragraph "Refunds are paid within thirty days of the" removed since HEAD; locked because: Legal approved/);
});

test('unlocking a locked block and changing it reports both', () => {
  const { put, cli } = repo();
  const list = blocks();
  list[1] = para('terms', terms.replace('thirty', 'sixty'));
  put(doc(list));
  const json = rows(cli('--locked-changed', 'HEAD', '--json', 'docs'));
  assert.equal(json.length, 1);
  assert.equal(json[0].rule, 'locked-unlocked');
  assert.match(json[0].message, /unlocked and changed since HEAD/);
});

test('re-indenting the file and reordering keys is not a change; an unlocked block may change', () => {
  const { put, cli } = repo();
  const list = blocks().map((b) => Object.fromEntries(Object.entries(b).reverse()));
  list[0] = para('intro', 'Welcome to our new shop.');
  put(doc(list), 4);
  const r = cli('--locked-changed', 'HEAD', '--json', 'docs');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(rows(r), []);
});

test('--locked-changed goes with --affected, and outside git is a usage error', () => {
  const { put, cli } = repo();
  const list = blocks();
  list[1] = para('terms', `${terms} Shipping is free.`, true);
  put(doc(list));
  const r = cli('--affected', 'HEAD', '--locked-changed', 'HEAD', '--json');
  assert.deepEqual(rows(r).map((p) => p.rule), ['locked-changed']);
  const outside = path.join(tmp, 'plain');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'a.json'), JSON.stringify(doc(blocks())));
  const o = spawnSync(process.execPath, [bin, 'check', '--no-config', '--locked-changed', 'HEAD', 'a.json'], { cwd: outside, env, encoding: 'utf8' });
  assert.equal(o.status, 2, o.stdout + o.stderr);
  assert.match(o.stderr, /--locked-changed needs a git checkout/);
});
