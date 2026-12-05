// SPDX-License-Identifier: Apache-2.0
// master-ref blocks: a doc derived from a master doc names it (a relative .json address inside the doc's
// folder) and the master's version it was made from. check's master check reads each master, and render
// writes each block as a "Based on <master title> v<version>" line linking the master.

import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { insideFolder, readInside } from './inside-folder.js';
import { isRelative, target } from './link-list.js';
import { titleOf } from './outline-folder.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const bare = (version) => version.replace(/^v(?=\d)/i, '');

/** Each master-ref block under the doc's blocks, nested ones too: { block, path, master, version }. */
export function masterRefs(doc) {
  const out = [];
  eachBlock(blocksOf(doc), (block, at) => {
    if (block.type === 'master-ref') out.push({ block, path: at, master: str(block.master), version: str(block.version) });
  });
  return out;
}

/** Whether any block of `doc` is a master-ref, the only docs the master check has anything to read in. */
export const hasMasterRef = (doc) => masterRefs(doc).length > 0;

/**
 * Where the master `href` of a doc at `file` is: { file, dir } inside the doc's folder `dir`, { outside: true } for
 * an address that leaves it (../, /, a web address, or a symlink whose real path is out of the folder), { none: true }
 * for none or a doc on stdin, which has no folder.
 */
export function masterFile(file, href) {
  if (href === '' || file === '-') return { none: true };
  if (!isRelative(href) || target(href) === '') return { outside: true };
  const dir = path.dirname(path.resolve(file));
  const at = path.resolve(dir, target(href));
  return insideFolder(dir, at) === null ? { outside: true } : { file: at, dir };
}

/** The master doc at `where` (masterFile's { file, dir }), parsed, else null (not there, not a plain file inside the folder, too big, not JSON). */
function readMaster(where) {
  try {
    return JSON.parse(readInside(where.dir, where.file, { encoding: 'utf8' }));
  } catch {
    return null;
  }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** a against b: below 0 older, 0 the same, above 0 newer; semver when both parse, else 0 for equal strings and NaN otherwise. */
export function compareVersions(a, b) {
  const x = SEMVER.exec(bare(a));
  const y = SEMVER.exec(bare(b));
  if (!x || !y) return bare(a) === bare(b) ? 0 : NaN;
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  // A prerelease comes before its release; two prereleases go by their dot parts, numbers below words.
  if (x[4] === y[4]) return 0;
  if (x[4] === undefined) return 1;
  if (y[4] === undefined) return -1;
  const p = x[4].split('.');
  const q = y[4].split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === q[i]) continue;
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const n = /^\d+$/.test(p[i]);
    const m = /^\d+$/.test(q[i]);
    if (n && m) return Number(p[i]) - Number(q[i]);
    if (n !== m) return n ? -1 : 1;
    return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/** The master check's problems in one doc at `file`: { rule, path, message }. */
export function masterProblems(file, doc) {
  const out = [];
  for (const ref of masterRefs(doc)) {
    const where = masterFile(file, ref.master);
    if (where.none) continue;
    if (where.outside) {
      out.push({ rule: 'master-outside', path: ref.path, message: `master ${shown(ref.master)} is not a doc inside this doc's folder; it is not read` });
      continue;
    }
    const master = readMaster(where);
    if (master === null) {
      out.push({ rule: 'master-missing', path: ref.path, message: `master ${shown(ref.master)} is not there` });
      continue;
    }
    const now = str(isMap(master) && isMap(master.meta) ? master.meta.version : undefined);
    if (ref.version === '' || now === '') continue;
    const order = compareVersions(ref.version, now);
    // Semver: only an older version is behind; other versions: any difference is.
    if (order < 0 || Number.isNaN(order)) out.push({ rule: 'master-outdated', path: ref.path, message: `derived from v${shown(bare(ref.version))} of ${shown(ref.master)}, master is now v${shown(bare(now))}` });
  }
  return out;
}

const basedOn = (ref, file) => {
  const where = masterFile(file, ref.master);
  const master = where.file ? readMaster(where) : null;
  const title = (master !== null ? titleOf(master, where.file) : '') || ref.master || 'master';
  const name = where.file ? { type: 'link', href: ref.master, children: [{ type: 'text', value: title }] } : { type: 'text', value: title };
  const tail = ref.version ? [{ type: 'text', value: ` v${bare(ref.version)}` }] : [];
  return { type: 'paragraph', ...(typeof ref.block.id === 'string' ? { id: ref.block.id } : {}), content: [{ type: 'text', value: 'Based on ' }, name, ...tail] };
};

/**
 * `doc` with each master-ref block, nested ones too, written as a paragraph "Based on <master title> v<version>",
 * the title a link to the master; a master outside the doc's folder, or not there, is its address in words, unlinked.
 * The doc itself is not changed; without master-refs it is returned as is.
 */
export function withBasedOn(doc, file) {
  const refs = masterRefs(doc);
  if (!refs.length) return doc;
  const lines = new Map(refs.map((ref) => [ref.block, basedOn(ref, file)]));
  const copy = (v, d) => {
    if (d >= MAX_VALUE_DEPTH) return v;
    if (lines.has(v)) return lines.get(v);
    if (Array.isArray(v)) return v.map((x) => copy(x, d + 1));
    return isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x, d + 1)])) : v;
  };
  return copy(doc, 0);
}
