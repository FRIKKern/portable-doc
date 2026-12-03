// SPDX-License-Identifier: Apache-2.0
// stats --authors sums each block's words to the author of the last commit that changed it, as blame
// finds it, so a reformat-only commit gives its author nothing. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-authors-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that stats spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['stats', ...args], io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const h = (id, text) => ({ id, type: 'heading', level: 2, text });
// a.json: Ada's 12 words, then Bo rewrites the Use section (10 words); b.json: Ada's 7 words, then Cy re-indents it.
const guide = [h('a', 'Install'), p('b', 'Run the installer first.'), h('c', 'Use'), p('d', 'Open a doc and check it.')];
const rewritten = [...guide.slice(0, 2), h('c', 'Usage today'), p('d', 'Open any doc then run check on it.')];
const tides = [h('x', 'Tides'), p('y', 'The sea rises twice a day.')];
const reformatted = JSON.stringify({ blocks: tides.map(({ id, type, ...rest }) => ({ ...rest, type, id })) }, null, 4);

let n = 0;
/** A repo whose docs folder gets one commit per step: [author, { name: text }]. */
function repo(steps) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (env, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  git({}, 'init', '-q');
  steps.forEach(([author, files], i) => {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'docs', name), text);
    git({}, 'add', '.');
    const when = `2026-0${i + 1}-01T12:00:00Z`;
    git({ GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: `${author.toLowerCase()}@example.com`, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }, 'commit', '-q', '-m', `by ${author}`);
  });
  return path.join(dir, 'docs');
}

const docs = () =>
  repo([
    ['Ada', { 'a.json': JSON.stringify({ blocks: guide }), 'b.json': JSON.stringify({ blocks: tides }) }],
    ['Bo', { 'a.json': JSON.stringify({ blocks: rewritten }) }],
    ['Cy', { 'b.json': reformatted }],
  ]);

test('stats --authors gives each author the words of the blocks they last changed, and a reformat nothing', async () => {
  const folder = docs();
  const r = await call(['--authors', folder, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { author: 'Ada', words: 12, blocks: 4, docs: [path.join(folder, 'b.json')] },
    { author: 'Bo', words: 10, blocks: 2, docs: [path.join(folder, 'a.json')] },
  ]);
  assert.doesNotMatch(r.stdout, /@/);
});

test('stats --authors prints a line per author, most words first, and --by-doc each doc\'s top author', async () => {
  const folder = docs();
  const r = await call(['--authors', '--by-doc', folder]);
  assert.equal(r.status, 0, r.stderr);
  const a = path.join(folder, 'a.json');
  const b = path.join(folder, 'b.json');
  assert.equal(r.stdout, `Ada: 12 words, 4 blocks, holds the most of ${b}\nBo: 10 words, 2 blocks, holds the most of ${a}\n\n${a}: Bo, 10 of 15 words\n${b}: Ada, 7 of 7 words\n`);
  const json = JSON.parse((await call(['--authors', '--by-doc', '--json', folder])).stdout);
  assert.deepEqual(json.docs, [
    { file: a, author: 'Bo', words: 10, total: 15 },
    { file: b, author: 'Ada', words: 7, total: 7 },
  ]);
});

test('stats --authors names emails only with --emails', async () => {
  const folder = docs();
  const text = await call(['--authors', '--emails', folder]);
  assert.match(text.stdout, /^Ada <ada@example\.com>: 12 words/);
  const rows = JSON.parse((await call(['--authors', '--emails', '--json', folder])).stdout);
  assert.deepEqual(rows.map((row) => [row.author, row.emails]), [['Ada', ['ada@example.com']], ['Bo', ['bo@example.com']]]);
});

test('stats --authors outside a git repository exits 2; --by-doc and --emails need --authors', async () => {
  const loose = path.join(tmp, 'loose');
  fs.mkdirSync(loose);
  fs.writeFileSync(path.join(loose, 'a.json'), JSON.stringify({ blocks: tides }));
  const r = await call(['--authors', loose]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository/);
  assert.equal((await call(['--by-doc', loose])).status, 2);
  assert.equal((await call(['--authors', '--csv', loose])).status, 2);
});
