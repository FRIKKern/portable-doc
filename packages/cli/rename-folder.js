// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename <folder> <new folder>`: which files the move takes, and moving them (git mv where git tracks one).

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { existsInside, insideFolder, isFileInside, listInside, mkdirInside, moveInside, rmdirInside, under } from './inside-folder.js';
import { addresses, isRelative, target } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Whether `file` is `folder` itself or lies under it, as path text. */
export const within = under;

/**
 * Old absolute path to new for the move of the folder `from` to `to`: each doc in `docs` ([{ file, doc }]) under
 * it, and each file under it that a doc's relative address names (an image), at the same relative place under
 * `to`; in path order.
 */
export function folderMoves(docs, from, to) {
  const files = new Set();
  for (const { file, doc } of docs) {
    // A doc, or a linked file, moves only when it lies in the folder by real path too: through a symlinked
    // subfolder that leads out, the move would carry a file out of its real place.
    if (within(from, file) && insideFolder(from, file) !== null) files.add(file);
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      if (within(from, at) && isFileInside(from, at)) files.add(at);
    }
  }
  return new Map(Array.from(files).sort().map((file) => [file, path.join(to, path.relative(from, file))]));
}

/**
 * Moves each file to its new path, with git mv where git tracks it, then removes the empty folders under each of
 * `emptied` (default `from` itself), and each of them when it is left empty. Each old path lies inside `from` and each new one inside `to` by real path (moveInside): a symlink
 * on either side that leads out is refused (EOUTSIDE) before anything moves.
 */
export function moveFiles(moves, from, to, force, emptied = [from]) {
  // Every move checked before the first: a refusal leaves the folder as it was.
  for (const [old, next] of moves) {
    if (insideFolder(from, old) === null || insideFolder(to, next) === null) throw Object.assign(new Error(`${old} -> ${next} leaves the folder by a symlink`), { code: 'EOUTSIDE' });
  }
  for (const [old, next] of moves) {
    mkdirInside(to, path.dirname(next));
    // git mv -k skips a file git does not track (or no git at all); that one moves as a plain file. Relative
    // paths, as git compares an absolute one to its top with symlinks resolved.
    const [here, there] = [path.basename(old), path.relative(path.dirname(old), next)];
    spawnSync('git', force ? ['mv', '-k', '-f', '--', here, there] : ['mv', '-k', '--', here, there], { cwd: path.dirname(old), stdio: 'ignore' });
    if (existsInside(from, old)) moveInside(from, old, to, next);
  }
  const prune = (dir) => {
    for (const entry of listInside(from, dir)) if (entry.isDirectory()) prune(path.join(dir, entry.name));
    if (listInside(from, dir).length === 0) rmdirInside(from, dir, { self: true });
  };
  for (const dir of emptied) if (existsInside(from, dir, { self: true })) prune(dir);
}
