import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-folders-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (file, value) => {
  const at = path.join(tmp, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  return at;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
write('old/a.json', { blocks: [p('x', 'The quick brown fox.'), p('y', 'Stays.')] });
write('new/a.json', { blocks: [p('x', 'The quick red fox.'), p('y', 'Stays.')] });
write('old/b.json', { blocks: [p('b', 'Equal.')] });
write('new/b.json', { blocks: [p('b', 'Equal.')] });
write('old/c.json', { blocks: [p('c', 'Only old.')] });
write('new/d/e.json', { blocks: [p('e', 'Only new.')] });
const [oldDir, newDir] = [path.join(tmp, 'old'), path.join(tmp, 'new')];

test('diff of two folders lists docs changed, removed and added by relative path, and exits 1', async () => {
  const r = await call(['diff', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `~ a.json  1 changed\n- c.json\n+ d/e.json\n${oldDir} → ${newDir}: 1 added, 1 removed, 1 changed\n`);
  assert.doesNotMatch(r.stdout, /b\.json/);
});

test('diff --json of two folders lists the same docs', async () => {
  const r = await call(['diff', '--json', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.added, ['d/e.json']);
  assert.deepEqual(out.removed, ['c.json']);
  assert.deepEqual(out.changed.map((c) => [c.path, c.summary.changed, c.summary.added]), [['a.json', 1, 0]]);
});

test('diff --markdown of two folders prints a list for a review comment', async () => {
  const r = await call(['diff', '--markdown', oldDir, newDir]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /\n\n- \*\*changed\*\* a\\\.json: 1 changed\n- \*\*removed\*\* c\\\.json\n- \*\*added\*\* d\\\/e\\\.json\n$/);
});

test('two folders holding the same docs exit 0', async () => {
  const r = await call(['diff', oldDir, oldDir]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, `${oldDir} → ${oldDir}: no changes\n`, '']);
});

test('a folder and a file, or a folder with --text, is a usage error', async () => {
  const mixed = await call(['diff', oldDir, path.join(newDir, 'a.json')]);
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /not a folder and a file/);
  const text = await call(['diff', '--text', oldDir, newDir]);
  assert.equal(text.status, 2);
  assert.match(text.stderr, /--text cannot go with folders/);
});

test('a bad doc is named, the other docs are still compared, and the exit is 2', async () => {
  write('bad-old/a.json', { blocks: [] });
  write('bad-old/z.json', { blocks: [] });
  write('bad-new/a.json', '{ not json');
  write('bad-new/z.json', { blocks: [p('z', 'New.')] });
  const r = await call(['diff', path.join(tmp, 'bad-old'), path.join(tmp, 'bad-new')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bad-new.a\.json: /);
  assert.match(r.stdout, /^~ z\.json {2}1 added\n/);
});

test('a bad doc on just one side is reported and makes folder diff exit 2', async () => {
  const removed = write('unpaired-old/bad.json', '{');
  const added = write('unpaired-new/null.json', 'null');
  write('unpaired-new/good.json', { blocks: [p('new', 'Added.')] });
  const r = await call(['diff', '--json', path.dirname(removed), path.dirname(added)]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.added, ['good.json', 'null.json']);
  assert.deepEqual(out.removed, ['bad.json']);
  assert.deepEqual(out.errors.map((e) => e.file), [removed, added]);
  assert.match(out.errors[0].message, /bad JSON/);
  assert.match(out.errors[1].message, /not a doc.*null/);
});

test('folder diff reports a directory it cannot read', async (t) => {
  const dir = path.join(tmp, 'unreadable');
  fs.mkdirSync(dir);
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (at, opts) => {
    if (at === dir) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
    return readdir(at, opts);
  });
  const r = await call(['diff', oldDir, dir]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /cannot read the folder .*unreadable.*permission denied/);
});

test('folder diff --html refuses output that aliases an input doc', async () => {
  const a = write('html-old/a.json', []);
  const b = write('html-new/a.json', [p('new', 'Added.')]);
  const before = fs.readFileSync(b, 'utf8');
  const alias = path.join(tmp, 'html-alias.html');
  fs.linkSync(b, alias);
  const r = await call(['diff', '--html', path.dirname(a), path.dirname(b), '-o', alias]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /-o would overwrite an input/);
  assert.equal(fs.readFileSync(b, 'utf8'), before);
});
