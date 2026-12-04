// SPDX-License-Identifier: Apache-2.0
// import given a folder writes one doc per Markdown note under it, at the same relative path
// under the -o folder; without -o, with -o inside the input, or with no Markdown, it exits 2.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-folder-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

const notes = path.join(tmp, 'notes');
const docs = path.join(tmp, 'out', 'docs');
const first = put('notes/a/first.md', '---\ntitle: First\n---\n# Hello\n\nText.\n');
const second = put('notes/b/c/second.markdown', '- a\n  - b\n\n  c\n');
put('notes/readme.txt', 'not a note');
put('notes/.hidden/skip.md', '# skipped\n');
put('notes/node_modules/skip.md', '# skipped\n');

test('import of a folder writes one doc per note', async () => {
  const r = await call(['import', notes, '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  const firstDoc = path.join(docs, 'a', 'first.json');
  const secondDoc = path.join(docs, 'b', 'c', 'second.json');
  assert.equal(r.stdout, `${first} -> ${firstDoc}\n${second} -> ${secondDoc}\n`);
  assert.match(r.stderr, new RegExp(`^${second.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:4: list_item_split at `, 'm'));
  assert.equal(JSON.parse(fs.readFileSync(firstDoc, 'utf8')).title, 'First');
  assert.equal(fs.existsSync(path.join(docs, '.hidden')) || fs.existsSync(path.join(docs, 'node_modules')), false);
  const checked = await call(['validate', docs]);
  assert.equal(checked.status, 0, checked.stdout);
  assert.equal(checked.stdout, `${firstDoc}: ok\n${secondDoc}: ok\n`);

  const json = JSON.parse((await call(['import', notes, '-o', docs, '--json'])).stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(json.files.map((f) => [f.file, f.output, f.ok]), [[first, firstDoc, true], [second, secondDoc, true]]);

  const bare = await call(['import', notes]);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /needs -o naming a folder/);
  assert.equal((await call(['import', notes, '-o', path.join(notes, 'docs')])).status, 2);
  assert.equal(fs.existsSync(path.join(notes, 'docs')), false);
  const empty = await call(['import', path.join(tmp, 'notes', 'a', '..', '..', 'out'), '-o', path.join(tmp, 'elsewhere')]);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /no Markdown \(\.md or \.markdown\) file in /);
});

test('a .txt note is a DokuWiki page only when data/pages/ lies at or below the folder imported', async () => {
  const kept = put('home/data/pages/notes/a.md', '# A\n');
  const todo = put('home/data/pages/notes/todo.txt', 'Todo\n====\n\n- milk\n');
  const outside = path.join(tmp, 'out', 'outside');
  const r = await call(['import', path.join(tmp, 'home', 'data', 'pages', 'notes'), '-o', outside]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${kept} -> ${path.join(outside, 'a.json')}\n`);
  assert.equal(fs.existsSync(path.join(outside, 'todo.json')), false);
  for (const [root, page] of [['home', ['data', 'pages', 'notes', 'todo.json']], [path.join('home', 'data', 'pages'), ['notes', 'todo.json']]]) {
    const wiki = path.join(tmp, 'out', 'wiki', root);
    const w = await call(['import', path.join(tmp, root), '-o', wiki, '--json']);
    assert.equal(w.status, 0, w.stderr);
    assert.ok(JSON.parse(w.stdout).files.some((f) => f.file === todo && f.output === path.join(wiki, ...page)), w.stdout);
  }
});
