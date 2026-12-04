// SPDX-License-Identifier: Apache-2.0
// merge-file as git's merge driver, set up by hook install --merge-driver and a .gitattributes line, in a temp
// repo: edits to two blocks merge cleanly, one block edited both ways is one Merge conflict callout, blocks added
// on each side keep both in order, and a result that would not validate leaves ours as it was. Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-merge-file-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The driver runs "npx portable-doc ...": a stand-in npx runs this checkout's CLI, with no network.
const shims = path.join(tmp, 'bin');
fs.mkdirSync(shims);
const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
fs.writeFileSync(path.join(shims, 'npx'), `#!/bin/sh\nwhile [ "$#" -gt 0 ] && [ "$1" != portable-doc ]; do shift; done\nshift\nexec ${q(process.execPath)} ${q(bin)} "$@"\n`, { mode: 0o755 });

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, PATH: `${shims}${path.delimiter}${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, text) => ({ id, type: 'paragraph', text });
const heading = (id, text) => ({ id, type: 'heading', level: 2, text });
const docText = (blocks) => `${JSON.stringify({ title: 'Harbour', blocks }, null, 2)}\n`;
let n = 0;

function run(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** base committed on main, theirs on a branch, ours on main, then git merge: { status, out, text, doc, ours }. */
function merge(base, ours, theirs) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => run(dir, 'git', args);
  const must = (...args) => {
    const r = git(...args);
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.out}`);
  };
  must('init', '-q', '-b', 'main');
  const hook = run(dir, process.execPath, [bin, 'hook', 'install', '--merge-driver']);
  assert.equal(hook.status, 0, hook.out);
  assert.match(hook.out, /installed: merge driver portable-doc/);
  assert.equal(git('config', 'merge.portable-doc.driver').out.trim(), 'npx portable-doc merge-file %O %A %B --marker-size %L');
  fs.writeFileSync(path.join(dir, '.gitattributes'), '*.json merge=portable-doc\n');
  const file = path.join(dir, 'harbour.json');
  const put = (blocks, message) => {
    fs.writeFileSync(file, docText(blocks));
    must('add', '.');
    must('commit', '-q', '-m', message);
  };
  put(base, 'base');
  must('switch', '-q', '-c', 'theirs');
  put(theirs, 'theirs');
  must('switch', '-q', 'main');
  put(ours, 'ours');
  const r = git('merge', '--no-edit', 'theirs');
  const text = fs.readFileSync(file, 'utf8');
  return { ...r, text, doc: JSON.parse(text), ours: docText(ours) };
}

const callouts = (doc) => doc.blocks.filter((b) => b.type === 'callout' && b.title === 'Merge conflict');

test('edits to two different sections merge with exit 0 and both kept', () => {
  const base = [heading('dock', 'Dock'), para('fuel', 'Fuel at the dock.'), heading('tide', 'Tide'), para('ebb', 'Leave on the ebb.')];
  const ours = [base[0], para('fuel', 'Fuel at the north dock.'), base[2], base[3]];
  const theirs = [base[0], base[1], base[2], para('ebb', 'Leave on the morning ebb.')];
  const r = merge(base, ours, theirs);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.doc, { title: 'Harbour', blocks: [base[0], ours[1], base[2], theirs[3]] });
});

test('one paragraph edited differently on both sides gives one Merge conflict callout with ours, then theirs, and exit 1', () => {
  const base = [heading('dock', 'Dock'), para('fuel', 'Fuel at the dock.'), para('ebb', 'Leave on the ebb.')];
  const ours = [base[0], para('fuel', 'Fuel at the north dock.'), base[2]];
  const theirs = [base[0], para('fuel', 'Fuel at the south dock.'), para('ebb', 'Leave on the morning ebb.')];
  const r = merge(base, ours, theirs);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /1 merge conflict/);
  const found = callouts(r.doc);
  assert.equal(found.length, 1, r.text);
  assert.equal(found[0].tone, 'warning');
  assert.deepEqual(found[0].slots.body, [para('fuel', 'Fuel at the north dock.'), { type: 'paragraph', text: 'Fuel at the south dock.' }]);
  assert.deepEqual(r.doc.blocks.map((b) => b.type), ['heading', 'callout', 'paragraph']);
  assert.deepEqual(r.doc.blocks[2], theirs[2], 'the block only theirs changed takes their change');
});

test('a block added on each side next to each other keeps both, ours then theirs', () => {
  const base = [para('a', 'Moor at the dock.'), para('b', 'Check the tide.')];
  const ours = [base[0], para('x', 'Coil the rope.'), base[1]];
  const theirs = [base[0], para('y', 'Stow the fenders.'), base[1]];
  const r = merge(base, ours, theirs);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.doc.blocks.map((b) => b.id), ['a', 'x', 'y', 'b']);
});

test('a merge whose result would not validate leaves ours unchanged and exits 1', () => {
  // Both sides add a block with id x, unlike each other: the merge would hold the id twice.
  const base = [para('a', 'Moor at the dock.')];
  const ours = [base[0], para('x', 'Coil the rope.')];
  const theirs = [base[0], para('x', 'Stow the fenders.')];
  const r = merge(base, ours, theirs);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /would not validate/);
  assert.equal(r.text, r.ours);
});
