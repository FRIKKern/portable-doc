// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> renames each relative link from one note to another note of the import
// to the doc it writes (./b.md#use -> ./b.json#use), one link_to_doc notice each; links to files that
// are not notes and URLs stay; --keep-links leaves every address; --check compares the relinked docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { addresses } from './link-list.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-links-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const hrefs = (file) => addresses(JSON.parse(fs.readFileSync(file, 'utf8')).blocks).map((a) => a.href);

const notes = path.join(tmp, 'notes');
const a = path.join(notes, 'a.md');
const b = path.join(notes, 'sub', 'b.md');
put(a, '# Alpha\n\nSee [use](./sub/b.md#use), [other](./other.md) and [site](https://example.com/c.md).\n');
put(b, '# Beta\n\nBack to [alpha](../a.md?v=1).\n');

test('import renames links between notes to their docs, keeps the rest, and names each rename', async () => {
  const out = path.join(tmp, 'out');
  const r = await call(['import', notes, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(hrefs(path.join(out, 'a.json')), ['./sub/b.json#use', './other.md', 'https://example.com/c.md']);
  assert.deepEqual(hrefs(path.join(out, 'sub', 'b.json')), ['../a.json?v=1']);
  assert.ok(r.stderr.includes(`${a}: link_to_doc at /blocks/1: ./sub/b.md#use -> ./sub/b.json#use\n`), r.stderr);
  assert.ok(r.stderr.includes(`${b}: link_to_doc at /blocks/1: ../a.md?v=1 -> ../a.json?v=1\n`), r.stderr);
  assert.equal(r.stderr.match(/link_to_doc/g).length, 2, r.stderr);
  const check = await call(['import', notes, '-o', out, '--check']);
  assert.equal(check.status, 0, check.stdout);
  assert.equal((await call(['import', notes, '-o', out, '--check', '--keep-links'])).status, 1);
});

test('--json lists each rename as a link_to_doc notice', async () => {
  const r = await call(['import', notes, '-o', path.join(tmp, 'json'), '--json']);
  assert.equal(r.status, 0, r.stderr);
  const files = JSON.parse(r.stdout).files;
  const notice = files.find((f) => f.file === a).notices.find((n) => n.code === 'link_to_doc');
  assert.deepEqual(notice, { code: 'link_to_doc', path: '/blocks/1', href: './sub/b.md#use', to: './sub/b.json#use' });
});

test('--keep-links leaves every address as written, with no notice', async () => {
  const out = path.join(tmp, 'kept');
  const r = await call(['import', notes, '-o', out, '--keep-links']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(hrefs(path.join(out, 'a.json')), ['./sub/b.md#use', './other.md', 'https://example.com/c.md']);
  assert.deepEqual(hrefs(path.join(out, 'sub', 'b.json')), ['../a.md?v=1']);
  assert.ok(!r.stderr.includes('link_to_doc'), r.stderr);
  assert.equal((await call(['import', notes, '-o', out, '--check', '--keep-links'])).status, 0);
});
