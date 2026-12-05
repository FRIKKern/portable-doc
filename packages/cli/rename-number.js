// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename <folder> --number`: which entries get which 01-, 02- prefix, and an order of moves with no clash.

import fs from 'node:fs';
import path from 'node:path';
import { folderMoves } from './rename-folder.js';

const PREFIX = /^(\d+)-(.+)$/;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function entry(abs, order, title) {
  const name = path.basename(abs);
  const m = PREFIX.exec(name);
  const rest = m ? m[2] : name;
  return { abs, name, rest, order, prefix: m ? Number(m[1]) : undefined, title: title || rest.replace(/\.json$/i, '') };
}

// Reading order: meta.order first, then the current prefix, then the title; the file name breaks a tie.
const group = (e) => (e.order !== undefined ? 0 : e.prefix !== undefined ? 1 : 2);
const before = (a, b) => group(a) - group(b) || (a.order ?? a.prefix ?? 0) - (b.order ?? b.prefix ?? 0) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0) || (a.name < b.name ? -1 : 1);

/**
 * The moves that keep a step from landing on a file another step has yet to move: a chain goes from its free
 * end, and a ring (01-a and 02-a swapping) parks one entry under a free name first. `pairs` [[from, to]].
 */
export function moveSteps(pairs) {
  const pending = new Map(pairs.filter(([a, b]) => a !== b));
  const steps = [];
  while (pending.size) {
    const free = Array.from(pending).find(([, to]) => !pending.has(to));
    if (free) {
      steps.push(free);
      pending.delete(free[0]);
      continue;
    }
    const [from, to] = pending.entries().next().value;
    let park;
    for (let i = 0; !park || fs.existsSync(park) || pending.has(park); i++) park = path.join(path.dirname(from), `.renumber-${i}-${path.basename(from)}`);
    steps.push([from, park]);
    pending.delete(from);
    pending.set(park, to);
  }
  return steps;
}

/**
 * The renumbering of `folder` (absolute): each doc in `docs` ([{ file, doc }]) directly in it but index.json, and
 * each subfolder that has a prefix already, in reading order, gets <NN>-<rest of its name>, NN `width` digits.
 * { renames: [[from, to]], steps (moveSteps), moves (every file's old path to new, for the links), taken, tooMany }.
 */
export function numberPlan(docs, folder, width) {
  const entries = [];
  for (const { file, doc } of docs) {
    if (path.dirname(file) !== folder || /^index\.json$/i.test(path.basename(file))) continue;
    const order = isMap(doc) && isMap(doc.meta) && Number.isFinite(doc.meta.order) ? doc.meta.order : undefined;
    entries.push({ ...entry(file, order, isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : ''), dir: false });
  }
  for (const d of fs.readdirSync(folder, { withFileTypes: true })) if (d.isDirectory() && PREFIX.test(d.name)) entries.push({ ...entry(path.join(folder, d.name), undefined, ''), dir: true });
  if (entries.length >= 10 ** width) return { tooMany: entries.length };
  entries.sort(before);
  const renamed = entries.map((e, i) => ({ ...e, to: path.join(folder, `${String(i + 1).padStart(width, '0')}-${e.rest}`) })).filter((e) => e.to !== e.abs);
  const sources = new Set(renamed.map((e) => e.abs));
  const taken = renamed.find((e) => !sources.has(e.to) && fs.existsSync(e.to))?.to;
  const moves = new Map();
  for (const e of renamed) {
    if (e.dir) for (const [a, b] of folderMoves(docs, e.abs, e.to)) moves.set(a, b);
    else moves.set(e.abs, e.to);
  }
  const renames = renamed.map((e) => [e.abs, e.to]);
  return { renames, steps: moveSteps(renames), moves, taken };
}
