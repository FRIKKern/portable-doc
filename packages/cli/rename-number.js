// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename <folder> --number`: the folder's docs and numbered subfolders in reading order, each given
// the name NN-<rest of its name>, and the order to move them in so no move lands on a name still in use.

import path from 'node:path';
import { listInside } from './inside-folder.js';
import { addresses, isRelative, target } from './link-list.js';

const PREFIX = /^([0-9]+)-(.+)$/;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * What --number numbers in `folder` (absolute), in reading order: each doc of `docs` ([{ file, doc }]) right in it
 * but index.json, and each subfolder whose name has a number prefix. First as the folder's index.json links them
 * (a link into a subfolder places it), then the rest by their number prefix, then the unnumbered docs by title.
 * Gives [{ name, rest }], `rest` the name less its prefix.
 */
export function readingOrder(docs, folder) {
  const entries = new Map();
  const add = (name, doc) => {
    const m = PREFIX.exec(name);
    const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title.trim() : name.replace(/\.json$/i, '');
    entries.set(name, { name, number: m ? Number(m[1]) : null, rest: m ? m[2] : name, title });
  };
  let index;
  for (const { file, doc } of docs) {
    if (path.dirname(file) !== folder) continue;
    if (path.basename(file) === 'index.json') index = doc;
    else add(path.basename(file), doc);
  }
  for (const e of listInside(folder, folder)) if (e.isDirectory() && PREFIX.test(e.name)) add(e.name, null);
  const linked = new Set();
  for (const a of index === undefined ? [] : addresses(blocksOf(index))) {
    if (!isRelative(a.href)) continue;
    const entry = entries.get(path.relative(folder, path.resolve(folder, target(a.href))).split(path.sep)[0]);
    if (entry) linked.add(entry);
  }
  const rest = Array.from(entries.values()).filter((e) => !linked.has(e));
  const byName = (a, b) => collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const numbered = rest.filter((e) => e.number !== null).sort((a, b) => a.number - b.number || byName(a, b));
  const unnumbered = rest.filter((e) => e.number === null).sort((a, b) => collator.compare(a.title, b.title) || byName(a, b));
  return Array.from(linked).concat(numbered, unnumbered);
}

/** The files under the folder `dir` inside `folder`, as paths relative to `dir`, at any depth. */
function filesUnder(folder, dir, rel = '') {
  const out = [];
  for (const e of listInside(folder, path.join(dir, rel))) {
    if (e.isDirectory()) for (const f of filesUnder(folder, dir, path.join(rel, e.name))) out.push(f);
    else out.push(path.join(rel, e.name));
  }
  return out;
}

/**
 * The entry renames (old absolute path to new) in an order that never moves onto a name still in use: a chain
 * a -> b -> c moves b first, and a ring is broken by moving one entry aside to a free .renumber- name first.
 * Gives [[from, to, entry]], `entry` the entry's path before any move.
 */
export function moveOrder(renames, folder) {
  const out = [];
  const done = new Set();
  for (const start of renames.keys()) {
    if (done.has(start)) continue;
    const chain = [start];
    for (let at = renames.get(start); renames.has(at) && !done.has(at) && at !== start; at = renames.get(at)) chain.push(at);
    for (const c of chain) done.add(c);
    const ring = renames.get(chain.at(-1)) === start;
    const aside = path.join(folder, `.renumber-${path.basename(start)}`);
    if (ring) out.push([start, aside, start]);
    for (let i = chain.length - 1; i >= (ring ? 1 : 0); i--) out.push([chain[i], renames.get(chain[i]), chain[i]]);
    if (ring) out.push([aside, renames.get(start), start]);
  }
  return out;
}

/**
 * What `rename <folder> --number` does, `width` the least number of digits: { moves, steps, taken }. `moves`, each
 * file's old absolute path to its new one (every file under a renamed subfolder too), is for rewriting links;
 * `steps` is the same file by file in the order to move them; `taken` a new path holding a file no move takes away;
 * `emptied` the subfolders (and .renumber- ones) the moves empty.
 */
export function numberPlan(docs, folder, width) {
  const renames = new Map();
  readingOrder(docs, folder).forEach((e, i) => {
    const name = `${String(i + 1).padStart(width, '0')}-${e.rest}`;
    if (name !== e.name) renames.set(path.join(folder, e.name), path.join(folder, name));
  });
  const here = new Map(listInside(folder, folder).map((e) => [path.join(folder, e.name), e]));
  const taken = Array.from(renames.values()).find((to) => here.has(to) && !renames.has(to));
  // A doc is one file; a subfolder moves with every file under it, so nothing is left behind in its old name.
  const files = new Map(Array.from(renames.keys(), (from) => [from, here.get(from)?.isDirectory() ? filesUnder(folder, from) : ['']]));
  const moves = new Map();
  for (const [from, to] of renames) for (const rel of files.get(from)) moves.set(path.join(from, rel), path.join(to, rel));
  const steps = new Map();
  const emptied = [];
  for (const [from, to, entry] of moveOrder(renames, folder)) {
    for (const rel of files.get(entry)) steps.set(path.join(from, rel), path.join(to, rel));
    if (here.get(entry)?.isDirectory()) emptied.push(from);
  }
  return { moves, steps, taken, emptied };
}
