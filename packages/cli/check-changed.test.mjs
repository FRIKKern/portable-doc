// SPDX-License-Identifier: Apache-2.0
// check --staged and --since run validate, lint and links over the changed docs only, picked as
// validate --staged and --since pick them; hook install --check puts check --staged in the hook.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-check-changed-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const valid = JSON.stringify({ blocks: [words('Boats leave at noon.')] });
const invalid = JSON.stringify({ blocks: [{ type: 'nope' }] });
const COUNTS = /^validate: \d+ problems?\nlint: \d+ problems?\nlinks: \d+ problems?\n$/m;
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, put, cli };
}

test('check --staged fails on a staged broken doc and ignores an unstaged one', () => {
  const { git, put, cli } = repo();
  put('docs/good.json', valid);
  git('add', 'docs/good.json');
  put('docs/loose.json', invalid);
  const clean = cli('check', '--staged');
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.equal(clean.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
  put('docs/bad.json', invalid);
  git('add', 'docs/bad.json');
  const r = cli('check', '--staged');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/bad\.json: validate unknown_block_type at \/blocks\/0\/type/m);
  assert.doesNotMatch(r.stdout, /loose\.json/);
});

test('check --staged checks a half-staged doc as it will be committed, and looks links up in the working tree', () => {
  const { git, put, cli } = repo();
  put('docs/a.json', invalid);
  git('add', 'docs/a.json');
  put('docs/a.json', valid);
  put('docs/guide.json', valid); // not staged, but there
  put('docs/b.json', JSON.stringify({ blocks: [linked('the guide', './guide.json')] }));
  git('add', 'docs/b.json');
  const r = cli('check', '--staged', '--json');
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.ok(rows.length >= 1 && rows.every((p) => p.file === 'docs/a.json' && p.check === 'validate'), r.stdout);
});

test('check --staged refuses --fix and --since, and exits 2 outside a git checkout', () => {
  const { cli } = repo();
  assert.equal(cli('check', '--staged', '--fix').status, 2);
  assert.equal(cli('check', '--staged', '--since', 'main').status, 2);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  const r = spawnSync(process.execPath, [bin, 'check', '--staged'], { cwd: plain, env, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--staged needs a git checkout/);
});

test('check --since main lists only the doc changed on the branch, skipping a deleted one', () => {
  const { git, put, cli } = repo();
  put('docs/old.json', invalid);
  put('docs/gone.json', valid);
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  git('switch', '-q', '-c', 'topic');
  put('docs/new.json', JSON.stringify({ blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] }));
  git('add', 'docs/new.json');
  git('rm', '-q', 'docs/gone.json');
  git('commit', '-q', '-m', 'change');
  const r = cli('check', '--since', 'main');
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, 'docs/new.json: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt\nvalidate: 0 problems\nlint: 1 problem\nlinks: 0 problems\n');
  const gh = cli('check', '--github', '--since', 'main');
  assert.match(gh.stdout, /^::warning file=docs\/new\.json,title=lint image-alt::/m);
  assert.doesNotMatch(gh.stdout, /old\.json|gone\.json/);
  const unknown = cli('check', '--since', 'no-such-ref');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no such commit/);
  assert.match(cli('check', '--since', 'topic').stdout, COUNTS);
});

test('hook install --check puts check --staged in the hook', () => {
  const { dir, cli } = repo();
  const r = cli('hook', 'install', '--check');
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 'utf8');
  assert.match(text, /^npx portable-doc check --staged \|\| exit \$\?$/m);
  assert.doesNotMatch(text, /validate --staged \|\|/);
  assert.equal(cli('hook', 'status').status, 0);
  assert.equal(cli('hook', 'status', '--check').status, 2);
});
