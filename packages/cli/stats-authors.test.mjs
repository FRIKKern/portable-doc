// SPDX-License-Identifier: Apache-2.0
// stats --authors sums each top-level block's words to the author who last changed it, by block-level blame.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-authors-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (text) => ({ type: 'paragraph', text });
// guide.json: 5 words by Ada, then 9 by Bo in its Setup section; tides.json: 5 words by Ada.
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), para('Read this first.'), heading('Setup'), para('Install it now.')] };
const TIDES = { title: 'Tides', blocks: [heading('Tides'), para('High water at noon.')] };
const REWRITE = 'Run the installer twice and then restart the machine.';

const put = (dir, name, doc, indent = 2) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, indent)}\n`);

/** A repository where Ada writes two docs, Bo rewrites guide.json's Setup paragraph and Cy only re-indents both. */
function repo() {
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  const commit = (who, message) => {
    git('add', '.');
    git('commit', '-q', '-m', message, '--author', `${who} <${who.toLowerCase()}@example.com>`);
  };
  git('init', '-q');
  put(dir, 'guide.json', GUIDE);
  put(dir, 'tides.json', TIDES);
  commit('Ada', 'Write the guide and tides');
  const guide = { ...GUIDE, blocks: [...GUIDE.blocks.slice(0, 3), para(REWRITE)] };
  put(dir, 'guide.json', guide);
  commit('Bo', 'Rewrite setup');
  put(dir, 'guide.json', guide, 4);
  put(dir, 'tides.json', TIDES, '\t');
  commit('Cy', 'Re-indent');
  return dir;
}
const dir = repo();

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const base = (rows) => rows.map((r) => ({ ...r, docs: r.docs.map((d) => ({ ...d, file: path.basename(d.file) })) }));

test('--authors gives each author the words of the blocks they last changed, and a reformat gives nothing', async () => {
  const r = await call(['stats', dir, '--authors', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(base(JSON.parse(r.stdout)), [
    { author: 'Ada', words: 10, blocks: 5, docs: [{ file: 'guide.json', words: 5 }, { file: 'tides.json', words: 5 }] },
    { author: 'Bo', words: 9, blocks: 1, docs: [{ file: 'guide.json', words: 9 }] },
  ]);
  const text = await call(['stats', dir, '--authors']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, text.stdout);
  assert.match(lines[0], /^Ada: 10 words, 5 blocks, most in .*guide\.json \(5 words\), .*tides\.json \(5 words\)$/);
  assert.match(lines[1], /^Bo: 9 words, 1 block, most in .*guide\.json \(9 words\)$/);
  assert.doesNotMatch(text.stdout, /Cy|@/);
});

test('--by-doc names each doc’s top author', async () => {
  const r = await call(['stats', dir, '--authors', '--by-doc', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { docs } = JSON.parse(r.stdout);
  assert.deepEqual(docs.map((d) => ({ ...d, file: path.basename(d.file) })), [
    { file: 'guide.json', author: 'Bo', words: 9, total: 14 },
    { file: 'tides.json', author: 'Ada', words: 5, total: 5 },
  ]);
  const text = await call(['stats', dir, '--authors', '--by-doc']);
  assert.match(text.stdout, /guide\.json: Bo, 9 of 14 words\n/);
  assert.match(text.stdout, /tides\.json: Ada, 5 of 5 words\n$/);
});

test('emails appear only with --emails', async () => {
  const plain = await call(['stats', dir, '--authors', '--by-doc', '--json']);
  assert.doesNotMatch(plain.stdout, /example\.com/);
  const r = await call(['stats', dir, '--authors', '--emails']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Ada <ada@example\.com>: 10 words/m);
  assert.match(r.stdout, /^Bo <bo@example\.com>: 9 words/m);
  const json = JSON.parse((await call(['stats', dir, '--authors', '--emails', '--json'])).stdout);
  assert.deepEqual(json.map((a) => [a.author, a.email]), [['Ada', 'ada@example.com'], ['Bo', 'bo@example.com']]);
});

test('--by-doc and --emails need --authors, which reads no stdin and goes with no other report', async () => {
  for (const [args, message] of [
    [['stats', dir, '--by-doc'], /--by-doc goes with --authors/],
    [['stats', dir, '--emails'], /--emails goes with --authors/],
    [['stats', '--authors'], /not stdin/],
    [['stats', dir, '--authors', '--csv'], /--authors cannot be used with --csv/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, message);
  }
});

test('--authors outside a git repository exits 2 and says so', async () => {
  const lone = path.join(tmp, 'lone');
  fs.mkdirSync(lone);
  put(lone, 'doc.json', TIDES);
  const r = await call(['stats', lone, '--authors']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not in a git repository/);
});
