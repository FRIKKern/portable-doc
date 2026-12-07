// SPDX-License-Identifier: Apache-2.0
// inside-folder.js: a path a doc, a link or a record names is reached only inside the folder, by real path;
// ../, an absolute path, a symlink (a file or a folder on the way) that leads out, a FIFO, a device and a file
// over the cap are refused, for reads and for writes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { existsInside, findFsPathCollision, insideFolder, isCaseInsensitiveDir, isFileInside, mkdirInside, moveInside, readInside, removeInside, statInside, writeInside } from './inside-folder.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// root/docs is the folder; root/outside.txt and root/away/ lie outside it, docs/out and docs/away.txt are symlinks out.
function tree() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'inside-folder-')));
  made.push(root);
  const docs = path.join(root, 'docs');
  fs.mkdirSync(path.join(docs, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(root, 'away'));
  fs.writeFileSync(path.join(root, 'outside.txt'), 'SECRET');
  fs.writeFileSync(path.join(root, 'away', 'a.txt'), 'AWAY');
  fs.writeFileSync(path.join(docs, 'in.txt'), 'in');
  fs.symlinkSync(path.join(root, 'away'), path.join(docs, 'out'), 'dir');
  fs.symlinkSync(path.join(root, 'outside.txt'), path.join(docs, 'away.txt'));
  fs.symlinkSync(path.join(docs, 'in.txt'), path.join(docs, 'sub', 'back.txt'));
  fs.symlinkSync(path.join(root, 'nothing'), path.join(docs, 'dangling'));
  return { root, docs };
}

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.code;
  }
  return 'none';
};

test('insideFolder takes a path inside by real path, and refuses ../, an absolute path and a symlink out', () => {
  const { root, docs } = tree();
  assert.equal(insideFolder(docs, 'in.txt'), path.join(docs, 'in.txt'));
  assert.equal(insideFolder(docs, 'sub/back.txt'), path.join(docs, 'in.txt'), 'a symlink that stays inside is its target');
  assert.equal(insideFolder(docs, 'sub/new/deeper.txt'), path.join(docs, 'sub/new/deeper.txt'), 'a path not there yet');
  assert.equal(insideFolder(docs, '../outside.txt'), null);
  assert.equal(insideFolder(docs, path.join(root, 'outside.txt')), null);
  assert.equal(insideFolder(docs, 'away.txt'), null);
  assert.equal(insideFolder(docs, 'out/a.txt'), null);
  assert.equal(insideFolder(docs, 'out/new.txt'), null, 'a write target behind a symlinked folder');
  assert.equal(insideFolder(docs, 'dangling'), null);
  assert.equal(insideFolder(docs, 'dangling/x'), null);
  assert.equal(insideFolder(docs, '.'), null);
  assert.equal(insideFolder(docs, '.', { self: true }), docs);
  assert.equal(insideFolder(docs, 'a\0b'), null);
});

test('readInside reads a plain file inside, and refuses one outside, a symlink out, a folder, a device and one over the cap', () => {
  const { docs } = tree();
  assert.equal(readInside(docs, 'in.txt', { encoding: 'utf8' }), 'in');
  assert.equal(code(() => readInside(docs, '../outside.txt')), 'EOUTSIDE');
  assert.equal(code(() => readInside(docs, 'away.txt')), 'EOUTSIDE');
  assert.equal(code(() => readInside(docs, 'out/a.txt')), 'EOUTSIDE');
  assert.equal(code(() => readInside(docs, 'sub')), 'ENOTFILE');
  assert.equal(code(() => readInside(docs, 'missing.txt')), 'ENOENT');
  fs.writeFileSync(path.join(docs, 'big.txt'), 'x'.repeat(100));
  assert.equal(code(() => readInside(docs, 'big.txt', { max: 99 })), 'ETOOBIG');
  assert.equal(readInside(docs, 'big.txt', { max: 100 }).length, 100);
  if (process.platform !== 'win32') {
    // /dev/zero reached through a symlink inside the folder is outside; the folder itself as / is not a plain file.
    fs.symlinkSync('/dev/zero', path.join(docs, 'zero.json'));
    assert.equal(code(() => readInside(docs, 'zero.json')), 'EOUTSIDE');
    assert.equal(code(() => readInside('/dev', 'zero')), 'ENOTFILE');
  }
});

test('readInside does not hang on a FIFO', { skip: process.platform === 'win32' || spawnSync('mkfifo', ['--help']).error !== undefined }, () => {
  const { docs } = tree();
  const fifo = path.join(docs, 'pipe.json');
  if (spawnSync('mkfifo', [fifo]).status !== 0) return;
  assert.equal(code(() => readInside(docs, 'pipe.json')), 'ENOTFILE');
});

test('writeInside writes inside, makes its folders, and never writes through a symlink out', () => {
  const { root, docs } = tree();
  writeInside(docs, 'new/page.md', 'hello');
  assert.equal(fs.readFileSync(path.join(docs, 'new/page.md'), 'utf8'), 'hello');
  assert.equal(code(() => writeInside(docs, '../victim.txt', 'x')), 'EOUTSIDE');
  assert.equal(code(() => writeInside(docs, 'out/victim.txt', 'x')), 'EOUTSIDE');
  assert.equal(code(() => writeInside(docs, 'away.txt', 'x')), 'EOUTSIDE');
  assert.equal(code(() => writeInside(docs, 'dangling', 'x')), 'EOUTSIDE');
  assert.equal(fs.readFileSync(path.join(root, 'outside.txt'), 'utf8'), 'SECRET');
  assert.equal(fs.existsSync(path.join(root, 'victim.txt')), false);
  assert.equal(fs.existsSync(path.join(root, 'away/victim.txt')), false);
  assert.equal(code(() => mkdirInside(docs, 'out/deeper')), 'EOUTSIDE');
  // A hard link to a file elsewhere is replaced, never written into; a FIFO is refused, not opened.
  fs.linkSync(path.join(root, 'outside.txt'), path.join(docs, 'hard.txt'));
  writeInside(docs, 'hard.txt', 'new');
  assert.equal(fs.readFileSync(path.join(docs, 'hard.txt'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(root, 'outside.txt'), 'utf8'), 'SECRET');
  if (process.platform !== 'win32' && spawnSync('mkfifo', [path.join(docs, 'pipe.md')]).status === 0) assert.equal(code(() => writeInside(docs, 'pipe.md', 'x')), 'ENOTFILE');
  assert.deepEqual(fs.readdirSync(docs).filter((n) => n.endsWith('.tmp')), [], 'no temp file left');
  // A site folder not there yet is made.
  writeInside(path.join(root, 'site'), 'a/b.md', 'x');
  assert.equal(fs.readFileSync(path.join(root, 'site/a/b.md'), 'utf8'), 'x');
});

test('removeInside takes a symlink itself away, never what it points to; moveInside keeps both ends inside', () => {
  const { root, docs } = tree();
  removeInside(docs, 'away.txt');
  assert.equal(fs.existsSync(path.join(docs, 'away.txt')), false);
  assert.equal(fs.readFileSync(path.join(root, 'outside.txt'), 'utf8'), 'SECRET');
  assert.equal(code(() => removeInside(docs, '../outside.txt')), 'EOUTSIDE');
  assert.equal(code(() => removeInside(docs, 'out/a.txt')), 'EOUTSIDE');
  assert.equal(code(() => moveInside(docs, 'out/a.txt', docs, 'moved.txt')), 'EOUTSIDE');
  assert.equal(code(() => moveInside(docs, 'in.txt', docs, 'out/in.txt')), 'EOUTSIDE');
  assert.equal(fs.readFileSync(path.join(root, 'away/a.txt'), 'utf8'), 'AWAY');
  moveInside(docs, 'in.txt', path.join(root, 'next'), 'x/in.txt');
  assert.equal(fs.readFileSync(path.join(root, 'next/x/in.txt'), 'utf8'), 'in');
  assert.equal(existsInside(docs, 'in.txt'), false);
  assert.equal(isFileInside(path.join(root, 'next'), 'x/in.txt'), true);
  assert.equal(existsInside(docs, '../outside.txt'), false);
});

test('writeInside { exclusive } makes only a new file; statInside stats only inside', () => {
  const { docs } = tree();
  writeInside(docs, 'new.txt', 'one', { exclusive: true });
  assert.equal(fs.readFileSync(path.join(docs, 'new.txt'), 'utf8'), 'one');
  assert.equal(code(() => writeInside(docs, 'new.txt', 'two', { exclusive: true })), 'EEXIST');
  assert.equal(fs.readFileSync(path.join(docs, 'new.txt'), 'utf8'), 'one');
  assert.equal(code(() => writeInside(docs, 'sub/back.txt', 'x', { exclusive: true })), 'EEXIST');
  assert.equal(code(() => writeInside(docs, 'out/victim.txt', 'x', { exclusive: true })), 'EOUTSIDE');
  assert.equal(statInside(docs, 'in.txt').size, 2);
  assert.equal(statInside(docs, 'away.txt'), null);
  assert.equal(statInside(docs, '../outside.txt'), null);
  assert.equal(statInside(docs, 'nothing.txt'), null);
});

test('writeInside gates internal directory symlinks behind rejectSymlinkDirs and handles 245-char ASCII stems without ENAMETOOLONG', () => {
  const { docs } = tree();
  fs.mkdirSync(path.join(docs, 'real-dir'), { recursive: true });
  fs.symlinkSync('real-dir', path.join(docs, 'alias-dir'), 'dir');
  assert.equal(code(() => writeInside(docs, 'alias-dir/page.md', 'nope', { rejectSymlinkDirs: true })), 'EOUTSIDE');
  assert.equal(fs.existsSync(path.join(docs, 'real-dir', 'page.md')), false);
  // Default writeInside allows in-folder directory aliases (e.g. publish --readme -o alias/README.md).
  writeInside(docs, 'alias-dir/page.md', 'via alias');
  assert.equal(fs.readFileSync(path.join(docs, 'real-dir', 'page.md'), 'utf8'), 'via alias');

  const longName = `${'a'.repeat(245)}.html`;
  writeInside(docs, longName, 'fits');
  assert.equal(fs.readFileSync(path.join(docs, longName), 'utf8'), 'fits');
  assert.deepEqual(fs.readdirSync(docs).filter((n) => n.endsWith('.tmp')), [], 'no temp file left');

  // isCaseInsensitiveDir probes an empty dir cleanly without leaving files behind.
  const emptyDir = path.join(docs, 'empty-probe');
  fs.mkdirSync(emptyDir);
  const expectedFold = fs.existsSync(path.join(docs, 'IN.TXT')) && fs.statSync(path.join(docs, 'IN.TXT')).ino === fs.statSync(path.join(docs, 'in.txt')).ino;
  assert.equal(isCaseInsensitiveDir(emptyDir), expectedFold);
  assert.deepEqual(fs.readdirSync(emptyDir), [], 'probe must leave empty dir clean');
  assert.equal(isCaseInsensitiveDir(path.join(emptyDir, 'not-yet')), expectedFold);
  assert.deepEqual(fs.readdirSync(emptyDir), [], 'probe on missing child must leave ancestor clean');

  // findFsPathCollision directly detects OS Unicode/case collisions and file-vs-dir collisions with zero leftovers.
  const planA = { target: 'a' };
  const planB = { target: 'b' };
  const fileHit = findFsPathCollision(emptyDir, [{ segs: ['\u017f.md'], plan: planA }, { segs: ['s.md'], plan: planB }]);
  const dirHit = findFsPathCollision(emptyDir, [{ segs: ['\u017f.md'], plan: planA }, { segs: ['s.md', 'child.md'], plan: planB }]);
  assert.deepEqual(fs.readdirSync(emptyDir), [], 'findFsPathCollision must remove its temporary probe directory');
  if (expectedFold) {
    assert.deepEqual(fileHit, [planA, planB]);
    assert.deepEqual(dirHit, [planA, planB]);
  } else {
    assert.equal(fileHit, null);
    assert.equal(dirHit, null);
  }
});
