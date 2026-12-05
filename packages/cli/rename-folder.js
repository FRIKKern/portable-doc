// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename <folder> <new folder>`: which files the move takes, and moving them (git mv where git tracks one).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { addresses, isRelative, target } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const isFile = (file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
const real = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
};

/** Whether `file` is `folder` itself or lies under it. */
export function within(folder, file) {
  const rel = path.relative(folder, file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * Old absolute path to new for the move of the folder `from` to `to`: each doc in `docs` ([{ file, doc }]) under
 * it, and each file under it that a doc's relative address names (an image), at the same relative place under
 * `to`; in path order. A linked file whose folder lies outside `from` by its real path (through a symlinked
 * subfolder) stays where it is: the move would take it out of its real place.
 */
export function folderMoves(docs, from, to) {
  const files = new Set();
  const realFrom = real(from);
  for (const { file, doc } of docs) {
    if (within(from, file)) files.add(file);
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      if (within(from, at) && isFile(at) && within(realFrom, real(path.dirname(at)))) files.add(at);
    }
  }
  return new Map(Array.from(files).sort().map((file) => [file, path.join(to, path.relative(from, file))]));
}

/** Moves each file to its new path, with git mv where git tracks it, then removes the folders under `from` the move left empty. */
export function moveFiles(moves, from, force) {
  for (const [old, next] of moves) {
    fs.mkdirSync(path.dirname(next), { recursive: true });
    // git mv -k skips a file git does not track (or no git at all); that one moves as a plain file. Relative
    // paths, as git compares an absolute one to its top with symlinks resolved.
    const [here, there] = [path.basename(old), path.relative(path.dirname(old), next)];
    spawnSync('git', force ? ['mv', '-k', '-f', '--', here, there] : ['mv', '-k', '--', here, there], { cwd: path.dirname(old), stdio: 'ignore' });
    if (fs.existsSync(old)) fs.renameSync(old, next);
  }
  const prune = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) prune(path.join(dir, entry.name));
    if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  };
  if (fs.existsSync(from)) prune(from);
}
