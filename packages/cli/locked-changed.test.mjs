// SPDX-License-Identifier: Apache-2.0
// check --locked-changed <ref>: in a temp git repo, a block locked at the ref whose words changed since, or that was
// removed, is an error naming the block and the reason meta.locks gives; unlocking and changing it says both; a new
// layout is no change; an unlocked block's edit is not reported; outside git is exit 2. Synthetic docs.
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

const TERMS = 'Refunds are paid within thirty days of the request.';
const blocks = (terms = TERMS, locked = true) => [
  { id: 'intro', type: 'paragraph', text: 'Welcome to the harbour shop.' },
  { id: 'terms', type: 'paragraph', text: terms, ...(locked ? { locked: true } : {}) },
  { id: 'notes', type: 'paragraph', text: 'Opening hours change in winter.' },
];
const doc = (list) => ({ title: 'Shop terms', meta: { locks: { terms: { reason: 'approved by legal', date: '2026-11-01' } } }, blocks: list });
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (value, indent = 2) => fs.writeFileSync(path.join(dir, 'docs/terms.json'), `${JSON.stringify(value, null, indent)}\n`);
  put(doc(blocks()));
  fs.writeFileSync(path.join(dir, 'docs/other.json'), `${JSON.stringify({ title: 'Other', blocks: [{ type: 'paragraph', text: 'Nothing locked here.' }] }, null, 2)}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  const cli = (...args) => spawnSync(process.execPath, [bin, 'check', '--no-config', '--skip', 'lint', ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, put, cli };
}

const rows = (r) => JSON.parse(r.stdout).filter((p) => p.check === 'locked');

test('a changed word in a locked block is an error naming the block, its first words and the lock reason', () => {
  const { put, cli } = repo();
  put(doc(blocks('Refunds are paid within sixty days of the request.')));
  const r = cli('--locked-changed', 'HEAD', 'docs', '--json');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const got = rows(r);
  assert.equal(got.length, 1, r.stdout);
  assert.deepEqual({ ...got[0], message: undefined }, { file: 'docs/terms.json', check: 'locked', rule: 'locked-changed', path: '/blocks/1', severity: 'error', message: undefined });
  assert.match(got[0].message, /^locked block changed since HEAD: "Refunds are paid within thirty days of the…" \(locked: approved by legal\)$/);
  const text = cli('--locked-changed', 'HEAD', 'docs');
  assert.equal(text.status, 1);
  assert.match(text.stdout, /docs\/terms\.json: error locked locked-changed at \/blocks\/1: locked block changed since HEAD/);
  assert.match(text.stdout, /^locked: 1 problem$/m);
});

test('a removed locked block is an error at its old place', () => {
  const { put, git, cli } = repo();
  const [intro, , notes] = blocks();
  put(doc([intro, notes]));
  git('commit', '-qam', 'drop the terms');
  const got = rows(cli('--locked-changed', 'HEAD~1', 'docs', '--json'));
  assert.equal(got.length, 1);
  assert.equal(got[0].path, '/blocks/1');
  assert.match(got[0].message, /^locked block removed since HEAD~1: "Refunds are paid/);
});

test('unlocking and changing a locked block says both', () => {
  const { put, cli } = repo();
  put(doc(blocks('Refunds are paid when we feel like it.', false)));
  const got = rows(cli('--locked-changed', 'HEAD', 'docs', '--json'));
  assert.equal(got.length, 1);
  assert.match(got[0].message, /^locked block unlocked and changed since HEAD: /);
});

test('a new layout or key order is no change, and an unlocked block may change', () => {
  const { put, cli } = repo();
  const [intro, terms, notes] = blocks();
  const reordered = { blocks: [{ ...intro, text: 'Welcome to the new harbour shop.' }, { locked: true, text: terms.text, type: 'paragraph', id: 'terms' }, notes], meta: doc([]).meta, title: 'Shop terms' };
  put(reordered, 4);
  const r = cli('--locked-changed', 'HEAD', 'docs', '--json');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(rows(r), []);
});

test('a renamed doc is held against its old path, and --affected keeps the rows', () => {
  const { dir, put, git, cli } = repo();
  put(doc(blocks('Refunds are never paid.')));
  git('mv', 'docs/terms.json', 'docs/shop-terms.json');
  git('commit', '-qam', 'rename');
  assert.ok(fs.existsSync(path.join(dir, 'docs/shop-terms.json')));
  const got = rows(cli('--affected', 'HEAD~1', '--locked-changed', 'HEAD~1', 'docs', '--json'));
  assert.equal(got.length, 1);
  assert.equal(got[0].file, 'docs/shop-terms.json');
});

test('outside a git checkout, or with --rule, it is a usage error', () => {
  const dir = path.join(tmp, 'plain');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hi there.', locked: true }] }));
  const r = spawnSync(process.execPath, [bin, 'check', '--no-config', '--locked-changed', 'HEAD', 'a.json'], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /--locked-changed needs a git checkout/);
  const { cli } = repo();
  const ruled = cli('--locked-changed', 'HEAD', '--rule', 'missing', 'docs');
  assert.equal(ruled.status, 2);
  assert.match(ruled.stderr, /--locked-changed cannot go with --rule/);
});
