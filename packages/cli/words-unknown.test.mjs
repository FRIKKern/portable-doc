import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

/** main(args) run from `dir`, its output caught. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(cwd);
  }
  return r;
}

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const COMMON = ['the', 'boats', 'runs', 'and', 'see', 'tide', 'we', 'receive', 'at', 'dock'];

/** A temp git root: two docs using Kubernetes five times, recieve once and kubectl only in code, and a team word list. */
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['words.txt'] } }));
  fs.writeFileSync(path.join(dir, 'words.txt'), `${COMMON.join('\n')}\n`);
  const a = [para('Kubernetes runs the boats.'), para('Kubernetes and Kubernetes see the tide.'), { type: 'code', code: 'kubectl apply' }];
  const b = [para('We recieve Kubernetes at the dock.'), para('Kubernetes runs.')];
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: a }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ blocks: b }));
  return dir;
}

test('words --unknown lists the words in no dictionary with counts, first places and likely typos, and skips code', async () => {
  const dir = folder();
  const r = await call(dir, ['words', '.', '--unknown', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map(({ word, count, typo }) => [word, count, typo]), [['Kubernetes', 5, false], ['recieve', 1, true]]);
  assert.match(rows[0].first.file, /a\.json$/);
  assert.equal(rows[0].first.path, '/blocks/0');
  assert.match(rows[1].first.file, /b\.json$/);
  assert.equal(rows[1].first.path, '/blocks/0');

  const text = await call(dir, ['words', '.', '--unknown']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, text.stdout);
  assert.match(lines[0], /^5 {2}Kubernetes {2}\S*a\.json:\/blocks\/0$/);
  assert.match(lines[1], /^1 {2}recieve {2}\S*b\.json:\/blocks\/0 {2}likely typo of "receive"$/);

  const min = await call(dir, ['words', '.', '--unknown', '--min', '2', '--json']);
  assert.deepEqual(JSON.parse(min.stdout).map((x) => x.word), ['Kubernetes']);
});

test('words --unknown --write adds the words that are not typos once, and lint then reports only the typo', async () => {
  const dir = folder();
  const first = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^added 1 word to words\.txt$/m);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${COMMON.join('\n')}\nKubernetes\n`);

  const again = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /^added 0 words to words\.txt$/m);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${COMMON.join('\n')}\nKubernetes\n`);

  const lint = await call(dir, ['lint', '.', '--only', 'spelling']);
  assert.equal(lint.status, 1, lint.stderr);
  const problems = lint.stdout.trimEnd().split('\n');
  assert.equal(problems.length, 1, lint.stdout);
  assert.match(problems[0], /b\.json: spelling at \/blocks\/0: "recieve" is in no dictionary, used once; did you mean "receive"/);
});

test('words --write takes only a file inside a folder given, and only with --unknown', async () => {
  const dir = folder();
  const outside = await call(dir, ['words', 'a.json', '--unknown', '--write', 'words.txt']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /--write words\.txt is not inside a folder given/);
  const plain = await call(dir, ['words', '.', '--write', 'words.txt']);
  assert.equal(plain.status, 2);
  assert.match(plain.stderr, /--write needs --unknown/);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `${COMMON.join('\n')}\n`);
});
