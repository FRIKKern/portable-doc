import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-stat-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const write = (value) => {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const before = [p('a', 'Stays put.'), p('b', 'The quick brown fox.'), p('m', 'Moves up.')];
const changed = [p('m', 'Moves up.'), p('a', 'Stays put.'), p('b', 'The quick red fox.'), p('c', 'New.')];

test('diff --stat prints one line of the non-zero counts and exits 1 when the docs differ', async () => {
  const r = await call(['diff', write(before), write(changed), '--stat']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '1 added, 1 moved, 1 changed\n', '']);
});

test('diff --stat counts removed blocks and doc keys', async () => {
  const r = await call(['diff', write({ title: 'Old', blocks: before }), write({ title: 'New', blocks: before.slice(1) }), '--stat']);
  assert.deepEqual([r.status, r.stdout], [1, '1 removed, doc keys changed\n']);
});

test('diff --stat prints no changes and exits 0 for equal docs', async () => {
  const r = await call(['diff', write(before), write(before), '--stat']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'no changes\n', '']);
});

test('diff --stat with --json, --markdown or --git is a usage error, exit 2', async () => {
  const [a, b] = [write(before), write(changed)];
  for (const other of ['--json', '--markdown']) {
    const r = await call(['diff', a, b, '--stat', other]);
    assert.equal(r.status, 2, other);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, new RegExp(`--stat cannot go with ${other}`));
  }
  const g = await call(['diff', '--git', '--stat', 'x.json', a, '0', '100644', b, '0', '100644']);
  assert.equal(g.status, 2);
  assert.match(g.stderr, /--stat cannot go with --git/);
});
