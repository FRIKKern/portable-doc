import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-folders-moved-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (file, value) => {
  const at = path.join(tmp, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, JSON.stringify(value, null, 2));
  return at;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
// a.json moves unchanged, b.json moves with one paragraph edited, c.json changes in place.
write('old/a.json', { blocks: [p('a1', 'Moves as is.')] });
write('new/sub/a.json', { blocks: [p('a1', 'Moves as is.')] });
write('old/b.json', { blocks: [p('b1', 'One.'), p('b2', 'Two.')] });
write('new/sub/b.json', { blocks: [p('b1', 'One.'), p('b2', 'Two, edited.')] });
write('old/c.json', { blocks: [p('c1', 'Before.')] });
write('new/c.json', { blocks: [p('c1', 'After.')] });
const [oldDir, newDir] = [path.join(tmp, 'old'), path.join(tmp, 'new')];
const none = { added: 0, removed: 0, moved: 0, changed: 0, doc: false };

test('diff of two folders lists a moved doc as one > line, with its counts when it also changed, and exits 1', async () => {
  const r = await call(['diff', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `> a.json → sub/a.json\n> b.json → sub/b.json  1 changed\n~ c.json  1 changed\n${oldDir} → ${newDir}: 2 moved, 1 changed\n`);
});

test('diff --json of two folders has moved rows and no added or removed paths for them', async () => {
  const r = await call(['diff', '--json', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual([out.added, out.removed], [[], []]);
  assert.deepEqual(out.moved, [{ from: 'a.json', to: 'sub/a.json', summary: none }, { from: 'b.json', to: 'sub/b.json', summary: { ...none, changed: 1 } }]);
  assert.deepEqual(out.changed.map((c) => c.path), ['c.json']);
});

test('diff --stat of two folders prints only the total counts', async () => {
  const r = await call(['diff', '--stat', oldDir, newDir]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '2 moved, 1 changed\n', '']);
  const same = await call(['diff', '--stat', oldDir, oldDir]);
  assert.deepEqual([same.status, same.stdout], [0, 'no changes\n']);
});

test('diff --markdown of two folders names a move as old → new', async () => {
  const r = await call(['diff', '--markdown', oldDir, newDir]);
  assert.match(r.stdout, /\n- \*\*moved\*\* a\\\.json → sub\\\/a\\\.json\n- \*\*moved\*\* b\\\.json → sub\\\/b\\\.json: 1 changed\n/);
});

test('docs that changed and share their ids with another removed doc are not paired', async () => {
  write('ids-old/x.json', { blocks: [p('k', 'X.')] });
  write('ids-old/y.json', { blocks: [p('k', 'Y.')] });
  write('ids-new/z.json', { blocks: [p('k', 'Z.')] });
  const r = await call(['diff', path.join(tmp, 'ids-old'), path.join(tmp, 'ids-new')]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^- x\.json\n- y\.json\n\+ z\.json\n.*: 1 added, 2 removed\n$/);
});

test('diff --stat --ignore-ids of two files whose ids were regenerated prints no changes and exits 0', async () => {
  const a = write('ids-a.json', { title: 'Notes', blocks: [p('a1', 'Stays.'), p('a2', 'Also stays.')] });
  const b = write('ids-b.json', { title: 'Notes', blocks: [p('b1', 'Stays.'), p('b2', 'Also stays.')] });
  const plain = await call(['diff', '--stat', a, b]);
  assert.deepEqual([plain.status, plain.stdout], [1, '2 added, 2 removed\n']);
  const r = await call(['diff', '--stat', '--ignore-ids', a, b]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'no changes\n', '']);
});
