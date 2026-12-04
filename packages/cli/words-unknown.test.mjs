import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const KNOWN = ['the', 'boats', 'run', 'on', 'and', 'receive', 'fuel', 'at', 'dock', 'we', 'use'];
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

/** A git root with docs using Kubernetes five times, recieve once and kubectl only as code, and a dictionary. */
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'words.txt'), `# team words\n${KNOWN.join('\n')}`);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['words.txt'] } }));
  const a = { blocks: [para(text('The boats run on Kubernetes and Kubernetes.')), para(text('We use '), text('kubectl', ['code']), text(' at the dock.'))] };
  const b = { blocks: [para(text('Boats recieve fuel at the Kubernetes dock.')), { type: 'code', code: 'kubectl apply' }, para(text('Kubernetes, Kubernetes.'))] };
  fs.writeFileSync(path.join(dir, 'docs', 'a.json'), JSON.stringify(a));
  fs.writeFileSync(path.join(dir, 'docs', 'b.json'), JSON.stringify(b));
  return dir;
}

test('words --unknown lists the words no dictionary knows, with counts, first places and likely typos, and skips code', async () => {
  const dir = folder();
  const r = await call(dir, ['words', 'docs', '--unknown', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((row) => ({ ...row, first: { file: path.basename(row.first.file), path: row.first.path } })), [
    { word: 'Kubernetes', count: 5, first: { file: 'a.json', path: '/blocks/0' }, typo: null },
    { word: 'recieve', count: 1, first: { file: 'b.json', path: '/blocks/0' }, typo: 'receive' },
  ]);
  const plain = await call(dir, ['words', 'docs', '--unknown']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /^5 {2}Kubernetes {2}\S*a\.json:\/blocks\/0\n1 {2}recieve {2}\S*b\.json:\/blocks\/0 {2}likely typo of "receive"\n$/);
  const min = await call(dir, ['words', 'docs', '--unknown', '--min', '2', '--json']);
  assert.deepEqual(JSON.parse(min.stdout).map((row) => row.word), ['Kubernetes']);
});

test('words --unknown --write adds the words kept to the dictionary once, and lint then reports only the typo', async () => {
  const dir = folder();
  const first = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stderr, 'words.txt: added 1 word\n');
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `# team words\n${KNOWN.join('\n')}\nKubernetes\n`);
  const again = await call(dir, ['words', '.', '--unknown', '--write', 'words.txt']);
  assert.equal(again.stderr, 'words.txt: added 0 words\n');
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `# team words\n${KNOWN.join('\n')}\nKubernetes\n`);
  const lint = await call(dir, ['lint', 'docs', '--only', 'spelling', '--json']);
  assert.equal(lint.status, 1, lint.stderr);
  const problems = JSON.parse(lint.stdout).flatMap((d) => d.problems);
  assert.deepEqual(problems.map((p) => p.message), ['"recieve" is in no dictionary, used once; did you mean "receive"?']);
});

test('--write goes with --unknown, and only to a file inside the folder read', async () => {
  const dir = folder();
  const alone = await call(dir, ['words', 'docs', '--write', 'docs/words.txt']);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--write goes with --unknown/);
  const outside = await call(dir, ['words', 'docs', '--unknown', '--write', 'words.txt']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /must be inside the folder read/);
  assert.equal(fs.readFileSync(path.join(dir, 'words.txt'), 'utf8'), `# team words\n${KNOWN.join('\n')}`);
});
