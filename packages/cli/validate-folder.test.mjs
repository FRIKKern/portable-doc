// SPDX-License-Identifier: Apache-2.0
// validate and explain given a folder check every .json doc under it, sorted,
// skipping dot folders and node_modules; a folder with no .json file is a usage error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-folder-'));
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

const content = path.join(tmp, 'content');
const good = put('content/a.json', JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] }));
const bad = put('content/sub/b.json', JSON.stringify({ blocks: [{ type: 'nope' }] }));
put('content/notes.txt', 'not a doc');
put('content/.hidden/c.json', '{ not json');
put('content/node_modules/d.json', '{ not json');

test('validate on a folder gives one result per .json doc under it, sorted, and exits 1', async () => {
  const r = await call(['validate', content]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const files = [...new Set(r.stdout.trim().split('\n').map((l) => l.slice(0, l.indexOf('.json:') + 5)))];
  assert.deepEqual(files, [good, bad]);
  assert.match(r.stdout, new RegExp(`^${good.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: ok$`, 'm'));
});

test('explain on a folder checks the same docs', async () => {
  const r = await call(['explain', content, '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => [f.file, f.ok]), [[good, true], [bad, false]]);
});

test('a folder with no .json file in it exits 2', async () => {
  fs.mkdirSync(path.join(tmp, 'empty', '.git'), { recursive: true });
  put('empty/.git/x.json', '{}');
  put('empty/readme.txt', 'nothing here');
  const r = await call(['validate', path.join(tmp, 'empty')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no \.json file in /);
});

test('a relative folder follows file symlinks only within that folder', { skip: process.platform === 'win32' }, async () => {
  put('symlinks/inside.txt', '[]');
  put('outside.json', '{');
  fs.symlinkSync('inside.txt', path.join(tmp, 'symlinks', 'inside.json'));
  fs.symlinkSync('../outside.json', path.join(tmp, 'symlinks', 'outside.json'));

  const valid = await call(['validate', '-C', tmp, 'symlinks', '--json']);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout).files, [{ file: path.join('symlinks', 'inside.json'), ok: true, errors: [] }]);

  const checked = await call(['check', '-C', tmp, 'symlinks', '--json']);
  assert.deepEqual([checked.status, JSON.parse(checked.stdout)], [0, []]);
});
