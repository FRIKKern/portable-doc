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
// a.json moves unchanged; b.json moves and one paragraph changes; c.json stays and changes; d.json is new.
write('old/a.json', { blocks: [p('a1', 'Alpha.')] });
write('new/sub/a.json', { blocks: [p('a1', 'Alpha.')] });
write('old/b.json', { blocks: [p('b1', 'Beta one.'), p('b2', 'Beta two.')] });
write('new/guides/b.json', { blocks: [p('b1', 'Beta one.'), p('b2', 'Beta two, edited.')] });
write('old/c.json', { blocks: [p('c1', 'Gamma.')] });
write('new/c.json', { blocks: [p('c1', 'Gamma, edited.')] });
write('new/d.json', { blocks: [p('d1', 'Delta.')] });
const [oldDir, newDir] = [path.join(tmp, 'old'), path.join(tmp, 'new')];

test('a folder diff lists a doc that moved as one > line, with its counts when it also changed, and exits 1', async () => {
  const r = await call(['diff', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, [
    '> a.json → sub/a.json',
    '> b.json → guides/b.json  1 changed',
    '~ c.json  1 changed',
    '+ d.json',
    `${oldDir} → ${newDir}: 1 added, 2 moved, 1 changed`,
    '',
  ].join('\n'));
});

test('a folder diff --json has the moved rows and leaves them out of added and removed', async () => {
  const r = await call(['diff', '--json', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.added, ['d.json']);
  assert.deepEqual(out.removed, []);
  assert.deepEqual(out.moved.map((m) => [m.from, m.to, m.summary.changed]), [['a.json', 'sub/a.json', 0], ['b.json', 'guides/b.json', 1]]);
  assert.deepEqual(out.changed.map((c) => c.path), ['c.json']);
});

test('a folder diff --markdown names a moved doc as a bullet', async () => {
  const r = await call(['diff', '--markdown', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /\n- \*\*moved\*\* b\\\.json → guides\\\/b\\\.json: 1 changed\n/);
});

test('a folder diff --stat prints only the total line', async () => {
  const r = await call(['diff', '--stat', oldDir, newDir]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, '1 added, 2 moved, 1 changed\n', '']);
  const same = await call(['diff', '--stat', oldDir, oldDir]);
  assert.deepEqual([same.status, same.stdout], [0, 'no changes\n']);
});

test('two docs whose ids match but more than one added doc has them stay removed and added', async () => {
  write('twin-old/x.json', { blocks: [p('t1', 'One.')] });
  write('twin-new/y.json', { blocks: [p('t1', 'One, edited.')] });
  write('twin-new/z.json', { blocks: [p('t1', 'One, edited again.')] });
  const r = await call(['diff', '--stat', path.join(tmp, 'twin-old'), path.join(tmp, 'twin-new')]);
  assert.deepEqual([r.status, r.stdout], [1, '2 added, 1 removed\n']);
});

test('two files with only regenerated ids: --stat --ignore-ids prints no changes and exits 0', async () => {
  const a = write('ids/a.json', { blocks: [p('x1', 'Same.'), p('x2', 'Text.')] });
  const b = write('ids/b.json', { blocks: [p('y1', 'Same.'), p('y2', 'Text.')] });
  const plain = await call(['diff', a, b, '--stat']);
  assert.equal(plain.status, 1);
  const r = await call(['diff', a, b, '--stat', '--ignore-ids']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, 'no changes\n', '']);
});
