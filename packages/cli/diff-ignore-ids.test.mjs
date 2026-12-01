import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-ignore-ids-'));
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

// The same doc twice, its ids regenerated: every block's, the nested ones' too.
const doc = (ids, second = 'The quick brown fox jumps.') => ({
  title: 'Notes',
  blocks: [
    { id: ids[0], type: 'paragraph', text: 'Stays put.' },
    { id: ids[1], type: 'paragraph', text: second },
    { id: ids[2], type: 'callout', slots: { body: [{ id: ids[3], type: 'paragraph', text: 'Inside.' }] } },
  ],
});
const old = doc(['a1', 'a2', 'a3', 'a4']);
const fresh = doc(['b1', 'b2', 'b3', 'b4']);

test('diff of docs equal but for every id exits 1 without --ignore-ids and 0 with it', async () => {
  const [a, b] = [write(old), write(fresh)];
  const plain = await call(['diff', a, b]);
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /3 added, 3 removed/);
  const ignored = await call(['diff', a, b, '--ignore-ids']);
  assert.deepEqual([ignored.status, ignored.stdout, ignored.stderr], [0, '', '']);
  const json = await call(['diff', a, b, '--ignore-ids', '--json']);
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout).equal, true);
});

test('diff --ignore-ids leaves out the id of a block in a callout slots.body', async () => {
  const callout = (id) => [{ id: 'c', type: 'callout', slots: { body: [{ id, type: 'paragraph', text: 'Inside.' }] } }];
  const [a, b] = [write({ blocks: callout('x1') }), write({ blocks: callout('y1') })];
  assert.equal((await call(['diff', a, b])).status, 1);
  const r = await call(['diff', a, b, '--ignore-ids']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
});

test('diff --ignore-ids shows one changed paragraph as exactly one ~ line', async () => {
  const [a, b] = [write(old), write(doc(['b1', 'b2', 'b3', 'b4'], 'The quick red fox jumps.'))];
  const r = await call(['diff', a, b, '--ignore-ids']);
  assert.equal(r.status, 1);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `${a} → ${b}: 0 added, 0 removed, 0 moved, 1 changed`);
  assert.deepEqual(lines.slice(1), ['~ paragraph at [1]: text: The quick [-brown-]{+red+} fox jumps.']);
  const md = await call(['diff', a, b, '--ignore-ids', '--markdown']);
  assert.equal(md.status, 1);
  assert.equal(md.stdout.split('\n').filter((l) => l.startsWith('- **')).length, 1);
});

test('diff --ignore-ids with --stat or --git is a usage error, exit 2', async () => {
  const [a, b] = [write(old), write(fresh)];
  const s = await call(['diff', a, b, '--ignore-ids', '--stat']);
  assert.deepEqual([s.status, s.stdout], [2, '']);
  assert.match(s.stderr, /--ignore-ids cannot go with --stat/);
  const g = await call(['diff', '--git', '--ignore-ids', 'x.json', a, '0', '100644', b, '0', '100644']);
  assert.equal(g.status, 2);
  assert.match(g.stderr, /--ignore-ids cannot go with --git/);
});
