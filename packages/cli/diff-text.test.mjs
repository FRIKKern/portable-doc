import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { lineDiff, unified } from './diff-text.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-text-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const write = (value, space) => {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(value, null, space));
  return file;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const words = ['Zero.', 'One.', 'Two.', 'Three.', 'Four.', 'Five.', 'Six.'];
const before = words.map((w, k) => p(`p${k}`, w));
const rewritten = words.map((w, k) => p(`p${k}`, k === 3 ? 'Three, rewritten.' : w));

test('diff --text gives one hunk with the changed line and three lines of context', async () => {
  const a = write(before);
  const b = write(rewritten);
  const r = await call(['diff', a, b, '--text']);
  // Paragraphs are lines with a blank line between them: Three. is line 7 of 13.
  const expected = [`--- ${a}`, `+++ ${b}`, '@@ -4,7 +4,7 @@', ' ', ' Two.', ' ', '-Three.', '+Three, rewritten.', ' ', ' Four.', ' ', ''].join('\n');
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, expected, '']);
});

test('diff --text colors the changed lines and hunk headers with --color always', async () => {
  const r = await call(['diff', write(before), write(rewritten), '--text', '--color', 'always']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\u001b\[31m-Three\.\u001b\[0m\n\u001b\[32m\+Three, rewritten\.\u001b\[0m/);
  assert.match(r.stdout, /\u001b\[36m@@ -4,7 \+4,7 @@\u001b\[0m/);
});

test('diff --text prints nothing and exits 0 for the same text in another JSON layout', async () => {
  const reordered = before.map((b) => ({ text: b.text, type: b.type, id: b.id }));
  const r = await call(['diff', write(before), write({ blocks: reordered }, 2), '--text']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
});

test('diff --text cannot go with --json, --markdown, --stat or --git', async () => {
  const a = write(before);
  for (const flag of ['--json', '--markdown', '--stat']) {
    const r = await call(['diff', a, a, '--text', flag]);
    assert.equal(r.status, 2, flag);
    assert.match(r.stderr, new RegExp(`--text cannot go with ${flag}`));
    assert.equal(r.stdout, '');
  }
  const git = await call(['diff', '--git', '--text', 'x', a, '0', '100644', a, '0', '100644']);
  assert.equal(git.status, 2);
  assert.match(git.stderr, /--text cannot go with --git/);
});

test('diff --text refuses a side longer than 20,000 lines with a plain message', async () => {
  const big = write(Array.from({ length: 15001 }, (_, k) => p(`b${k}`, `Line ${k}.`)));
  const r = await call(['diff', write(before), big, '--text']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${big}: 30001 lines of text, more than --text compares (20,000)\n`);
});

test('lineDiff puts removals before additions and unified numbers empty sides as diff -u does', () => {
  assert.deepEqual(lineDiff(['a', 'b', 'c'], ['a', 'x', 'c']), [
    { op: '=', text: 'a' },
    { op: '-', text: 'b' },
    { op: '+', text: 'x' },
    { op: '=', text: 'c' },
  ]);
  assert.deepEqual(unified(lineDiff([], ['new']), 'a', 'b'), ['--- a', '+++ b', '@@ -0,0 +1 @@', '+new']);
  assert.deepEqual(unified(lineDiff(['x', 'y'], ['x', 'y']), 'a', 'b'), []);
  // Two changes far apart are two hunks.
  const long = Array.from({ length: 20 }, (_, k) => `l${k}`);
  const edited = long.map((l, k) => (k === 1 || k === 18 ? `${l}!` : l));
  const hunks = unified(lineDiff(long, edited), 'a', 'b').filter((l) => l.startsWith('@@'));
  assert.deepEqual(hunks, ['@@ -1,5 +1,5 @@', '@@ -16,5 +16,5 @@']);
});
