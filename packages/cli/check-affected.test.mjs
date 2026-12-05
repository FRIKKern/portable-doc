// SPDX-License-Identifier: Apache-2.0
// check --affected <ref>: in a git repo of 50 docs, only the docs changed since the ref and the docs that link to
// them (or to a doc deleted or renamed away since) are checked, their links still resolved against the whole
// folder, so a dead link to a deleted doc is caught and an unrelated doc's problem is not. Synthetic docs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-check-affected-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, text) => ({ id, type: 'paragraph', text });
const link = (id, value, href) => ({ id, type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const wiki = (id, target) => ({ id, type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const doc = (title, blocks) => JSON.stringify({ title, blocks });
const num = (i) => `d${i < 10 ? '0' : ''}${i}`;
let n = 0;

// 50 docs: d01 links to d10, d02 to d20, d03 names [[d20]], d31 to d32, d42 to d40; d10 and d30 each repeat a word.
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
  const special = {
    d01: [link('a', 'The harbour guide', './d10.json')],
    d02: [link('a', 'The tide tables', './d20.json')],
    d03: [wiki('a', 'd20')],
    d10: [para('a', 'Moor the the boat.')],
    d30: [para('a', 'Check the the tide.')],
    d31: [link('a', 'The rope guide', './d32.json')],
    d42: [link('a', 'The knot guide', './d40.json')],
  };
  for (let i = 0; i < 50; i++) put(`docs/${num(i)}.json`, doc(`Doc ${num(i)}`, special[num(i)] ?? [para('a', `Notes for doc ${i}.`)]));
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  const cli = (...args) => spawnSync(process.execPath, [bin, 'check', '--no-config', ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, put, cli };
}

const listed = (out) => out.split('\n').filter((l) => l.startsWith('docs/'));

test('check --affected checks the edited doc and the docs linking to it or to a deleted one, and no other', () => {
  const { dir, put, cli } = repo();
  put('docs/d10.json', doc('Doc d10', [para('a', 'Moor the the boat.'), para('b', 'Coil the the rope.')]));
  fs.unlinkSync(path.join(dir, 'docs/d20.json'));
  const r = cli('--affected', 'HEAD', '--verbose', 'docs');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, [
    'affected HEAD: 4 docs',
    '  docs/d01.json: links to docs/d10.json',
    '  docs/d02.json: links to docs/d20.json',
    '  docs/d03.json: links to docs/d20.json',
    '  docs/d10.json: changed',
    '',
  ].join('\n'));
  // The dead link to the deleted doc is caught; the edited doc's problems are reported; d30's old one is not.
  assert.match(r.stdout, /^docs\/d02\.json: links missing at \/blocks\/0: \.\/d20\.json is not there$/m);
  assert.match(r.stdout, /^docs\/d10\.json: lint repeated-word at \/blocks\/1: /m);
  assert.ok(listed(r.stdout).every((l) => /^docs\/d(01|02|03|10)\.json: /.test(l)), r.stdout);
  // Without --verbose, nothing on stderr; a plain check of the folder still reads d30.
  assert.equal(cli('--affected', 'HEAD', 'docs').stderr, '');
  assert.match(cli('docs').stdout, /^docs\/d30\.json: lint repeated-word/m);
});

test('check --affected follows a rename: the moved doc and the docs linking to its old path', () => {
  const { git, cli } = repo();
  git('mv', 'docs/d40.json', 'docs/knots.json');
  const r = cli('--affected', 'HEAD', '--verbose');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, 'affected HEAD: 2 docs\n  docs/d42.json: links to docs/d40.json\n  docs/knots.json: renamed from docs/d40.json\n');
  assert.match(r.stdout, /^docs\/d42\.json: links missing at \/blocks\/0: \.\/d40\.json is not there$/m);
});

test('check --affected with --new-since reports only the problems new since that ref', () => {
  const { put, cli } = repo();
  put('docs/d10.json', doc('Doc d10', [para('a', 'Moor the the boat.'), para('b', 'Coil the the rope.')]));
  const r = cli('--affected', 'HEAD', '--new-since', 'HEAD', '--json', 'docs');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.problems.map((p) => `${p.file} ${p.path}`), ['docs/d10.json /blocks/1']);
  assert.equal(out.old, 1);
  // Fixed again: nothing new, so it passes.
  put('docs/d10.json', doc('Doc d10', [para('a', 'Moor the the boat.'), para('b', 'Coil the rope.')]));
  assert.equal(cli('--affected', 'HEAD', '--new-since', 'HEAD', 'docs').status, 0);
});

test('check --affected outside git, with an unknown ref or with --since exits 2', () => {
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.json'), doc('A', [para('a', 'Fine.')]));
  const out = spawnSync(process.execPath, [bin, 'check', '--no-config', '--affected', 'main', '.'], { cwd: plain, env, encoding: 'utf8' });
  assert.equal(out.status, 2, out.stdout + out.stderr);
  assert.match(out.stderr, /--affected needs a git checkout/);
  const { cli } = repo();
  const unknown = cli('--affected', 'nope', 'docs');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /--affected nope: no such commit/);
  assert.equal(cli('--affected', 'HEAD', '--since', 'HEAD', 'docs').status, 2);
  assert.equal(cli('--verbose', 'docs').status, 2);
});
