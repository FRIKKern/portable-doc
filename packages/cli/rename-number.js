// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename <folder> --number`: keep the 01-, 02- prefixes of a folder's file names in its reading order.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { addresses, isRelative, target } from './link-list.js';
import { folderMoves, within } from './rename-folder.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const PREFIX = /^([0-9]+)-(.+)$/;
const INDEX = /^(?:index|readme)\.json$/i;
const by = (x, y) => (x === y ? 0 : x < y ? -1 : 1);

/**
 * The renames that number the entries of `folder` (absolute): each doc in `docs` ([{ file, doc }], files absolute)
 * directly in it but its index (index.json or README.json), and each folder in it whose name starts with a number
 * and a dash. Reading order: the order the index's relative links first name them, then the rest by their old
 * number, then those with none by title. Each becomes <number>-<the rest of its name>, the number `width` digits
 * at least. Gives { steps, moves, taken }: steps, [[old, new]] of entries, ordered so none lands on a name still
 * to move (a cycle goes through a .numbering- name); moves, old absolute path to new of every doc and linked file
 * that moves, a folder's contents too; taken, a new path another file has already, else undefined.
 */
export function numberMoves(docs, folder, width) {
  const byFile = new Map(docs.map((d) => [d.file, d.doc]));
  const entries = [];
  for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, e.name);
    const m = PREFIX.exec(e.name);
    if (e.isDirectory() ? !m : !(byFile.has(file) && !INDEX.test(e.name))) continue;
    const rest = m ? m[2] : e.name;
    const doc = byFile.get(file);
    const title = (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '') || rest.replace(/\.json$/i, '');
    entries.push({ file, name: e.name, rest, dir: e.isDirectory(), n: m ? Number(m[1]) : Infinity, title: title.toLowerCase(), rank: Infinity });
  }
  const index = docs.find((d) => path.dirname(d.file) === folder && INDEX.test(path.basename(d.file)));
  let rank = 0;
  for (const a of index ? addresses(blocksOf(index.doc)) : []) {
    if (!isRelative(a.href)) continue;
    const at = path.resolve(folder, target(a.href));
    const hit = entries.find((x) => x.rank === Infinity && (x.dir ? within(x.file, at) : x.file === at));
    if (hit) hit.rank = rank++;
  }
  entries.sort((a, b) => by(a.rank, b.rank) || by(a.n, b.n) || by(a.title, b.title) || by(a.name, b.name));

  const renames = new Map();
  const moves = new Map();
  entries.forEach((x, i) => {
    const next = path.join(folder, `${`${i + 1}`.padStart(width, '0')}-${x.rest}`);
    if (next === x.file) return;
    renames.set(x.file, next);
    if (x.dir) for (const [a, b] of folderMoves(docs, x.file, next)) moves.set(a, b);
    else moves.set(x.file, next);
  });
  const taken = Array.from(renames.values()).find((to) => fs.existsSync(to) && !renames.has(to));

  // A rename waits while its new name is one still to move away; a cycle of them parks one under a spare name first.
  const pending = new Map(renames);
  const steps = [];
  while (pending.size > 0) {
    const free = Array.from(pending).find(([, to]) => !pending.has(to));
    const [old, to] = free ?? pending.entries().next().value;
    pending.delete(old);
    if (free) steps.push([old, to]);
    else {
      const park = path.join(folder, `.numbering-${path.basename(old)}`);
      steps.push([old, park]);
      pending.set(park, to);
    }
  }
  return { steps, moves, taken };
}

/** Takes each step, a file or a whole folder, with git mv where git tracks it, else as a plain rename. */
export function moveSteps(steps) {
  for (const [old, next] of steps) {
    spawnSync('git', ['mv', '-k', '--', path.basename(old), path.basename(next)], { cwd: path.dirname(old), stdio: 'ignore' });
    if (fs.existsSync(old)) fs.renameSync(old, next);
  }
}
