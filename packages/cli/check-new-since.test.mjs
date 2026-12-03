// SPDX-License-Identifier: Apache-2.0
// check --new-since <ref>: the docs changed since a git ref are held against themselves at that ref by
// --baseline's fingerprint, so only problems they did not have then are reported and fail; a last line
// counts the old ones left, and a doc added since has only new problems. Synthetic docs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-check-new-since-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, text) => ({ id, type: 'paragraph', text });
// Two repeated-word problems, at /blocks/0 and /blocks/1.
const OLD = [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.')];
const doc = (blocks) => JSON.stringify({ title: 'Harbour', blocks });
let n = 0;

function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
  const cli = (...args) => spawnSync(process.execPath, [bin, 'check', '--no-config', ...args], { cwd: dir, env, encoding: 'utf8' });
  put('docs/a.json', doc(OLD));
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  return { git, put, cli };
}

test('check --new-since reports and fails only on a problem added since the ref, counting the old ones', () => {
  const { put, cli } = repo();
  put('docs/a.json', doc([...OLD, para('three', 'Coil the the rope.')]));
  const r = cli('--new-since', 'HEAD');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout.split('\n').filter((l) => l.startsWith('docs/')).length, 1, r.stdout);
  assert.match(r.stdout, /^docs\/a\.json: lint repeated-word at \/blocks\/2: /m);
  assert.match(r.stdout, /^lint: 1 problem$/m);
  assert.match(r.stdout, /^new-since HEAD: 2 old problems left$/m);
  // As JSON: { problems, old }.
  const json = cli('--new-since', 'HEAD', '--json');
  assert.equal(json.status, 1, json.stderr);
  const out = JSON.parse(json.stdout);
  assert.deepEqual(out.problems.map((p) => p.path), ['/blocks/2']);
  assert.equal(out.old, 2);
  // --format compact lists the new one, the count line on stderr.
  const compact = cli('--new-since', 'HEAD', '--format', 'compact');
  assert.equal(compact.status, 1, compact.stderr);
  assert.equal(compact.stdout.split('\n').filter(Boolean).length, 1, compact.stdout);
  assert.match(compact.stderr, /^new-since HEAD: 2 old problems left$/m);

  // Fixed, the doc still changed: nothing new, the two old ones counted.
  put('docs/a.json', doc([...OLD, para('three', 'Coil the rope.')]));
  const fixed = cli('--new-since', 'HEAD');
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fixed.stdout, /^lint: 0 problems$/m);
  assert.match(fixed.stdout, /^new-since HEAD: 2 old problems left$/m);
  // A plain check of the same doc still fails on the old two.
  assert.equal(cli('docs').status, 1);
});

test('check --new-since counts every problem of a doc added since the ref as new', () => {
  const { git, put, cli } = repo();
  put('docs/b.json', doc(OLD));
  git('add', 'docs/b.json');
  const r = cli('--new-since', 'HEAD');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^docs\/b\.json: lint repeated-word at \/blocks\/0: /m);
  assert.match(r.stdout, /^docs\/b\.json: lint repeated-word at \/blocks\/1: /m);
  assert.doesNotMatch(r.stdout, /a\.json/);
  assert.match(r.stdout, /^lint: 2 problems$/m);
  assert.match(r.stdout, /^new-since HEAD: 0 old problems left$/m);
});

test('check --new-since refuses --since, --staged and a baseline, and exits 2 on an unknown ref', () => {
  const { cli } = repo();
  for (const other of [['--since', 'HEAD'], ['--staged'], ['--baseline', 'base.json']]) {
    const r = cli('--new-since', 'HEAD', ...other);
    assert.equal(r.status, 2, `${other[0]}: ${r.stderr}`);
    assert.match(r.stderr, /--new-since cannot go with/);
  }
  const r = cli('--new-since', 'no-such-ref');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--new-since "?no-such-ref"?: no such commit/);
});
