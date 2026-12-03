// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --baseline`: a repo's known problems, kept in a file, so check fails only on new
// ones. Each problem is known by a fingerprint that holds while its block moves: its file, check/rule,
// and its spot as the nearest block on its path with an id, else its top-level block's text hash.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { jsonText, writeWords } from './shared.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const hash = (s) => createHash('sha256').update(s).digest('hex');
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');

/**
 * Where a block path points, as a key that stays while the block moves: `#id` of the deepest object on the
 * path with a string id, else `=hash` of the top-level block's JSON, then the rest of the path under it.
 * The doc's root ('') and a path it cannot follow are kept as they are.
 */
export function spotKey(doc, pointer) {
  if (!pointer) return '';
  const steps = pointer.split('/').slice(1);
  let node = doc;
  let at = 0;
  let key = null;
  let first = Array.isArray(doc) ? 0 : 1; // the step that enters a top-level block: /N, or /blocks/N
  if (!Array.isArray(doc) && steps[0] !== 'blocks') return pointer;
  for (let i = 0; i < steps.length; i++) {
    if (node === null || typeof node !== 'object') return pointer;
    node = node[Array.isArray(node) ? Number(unescape(steps[i])) : unescape(steps[i])];
    if (node === undefined) return pointer;
    if (i === first) (key = `=${hash(JSON.stringify(node))}`), (at = i + 1), (first = -1);
    if (isMap(node) && typeof node.id === 'string' && node.id !== '') (key = `#${node.id}`), (at = i + 1);
  }
  return key === null ? pointer : [key, ...steps.slice(at)].join('/');
}

/** The real folder `file` is in, links followed; as written when it is gone (a staged doc deleted since). */
export function folderOf(file) {
  const dir = path.dirname(path.resolve(file));
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

/** `file`'s path from `dir` (a real folder), /-separated. */
export const fromDir = (dir, file) => path.relative(dir, path.join(folderOf(file), path.basename(file))).split(path.sep).join('/');

/**
 * Each problem's baseline entry { file, check, rule, path, fingerprint }, `file` from `dir` (the baseline's real folder).
 * `docs` maps each shown name to { file, doc }. A problem repeated at the same spot counts its repeats, so none is
 * merged away. A file check could not read (check read) has no entry.
 */
export function entriesOf(problems, docs, dir) {
  const seen = new Map();
  return problems.map((p) => {
    const d = docs.get(p.file);
    if (!d) return null;
    const file = fromDir(dir, d.file);
    const key = [file, `${p.check}/${p.rule}`, spotKey(d.doc, p.path)].join('\u0000');
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return { file, check: p.check, rule: p.rule, path: p.path, fingerprint: hash(n ? `${key}\u0000${n}` : key) };
  });
}

/** The entries in a baseline file, or { error } naming why it cannot be read. */
export function readBaseline(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { error: `${shown(file)}: cannot be read as a baseline (${error.code === 'ENOENT' ? 'no such file; write one with check --write-baseline' : error.message})` };
  }
  if (!Array.isArray(data) || !data.every((e) => isMap(e) && typeof e.fingerprint === 'string' && typeof e.file === 'string')) {
    return { error: `${shown(file)}: a baseline is a list of { file, check, rule, path, fingerprint }, as check --write-baseline writes it` };
  }
  return { entries: data };
}

/** Writes `entries` to `file`; null, or the error's words. */
export function writeBaseline(file, entries) {
  try {
    fs.writeFileSync(file, jsonText(entries.map(({ file: f, check, rule, path: p, fingerprint }) => ({ file: f, check, rule, path: p, fingerprint }))));
    return null;
  } catch (error) {
    return `${shown(file)}: ${writeWords(error)}`;
  }
}

/**
 * `problems` held against the baseline's `entries`: { shown, hidden, fixed, kept }. `mine` is each problem's entry
 * (null for an unread file). An entry is fixed when its file is gone from `dir` (the baseline's folder), or was checked
 * (`checked`, files from `dir`) with its check run (`checks`) and no problem has its fingerprint; `kept` is the rest.
 */
export function holdBaseline(problems, mine, entries, { checked, checks, dir }) {
  const known = new Set(entries.map((e) => e.fingerprint));
  const found = new Set(mine.filter(Boolean).map((e) => e.fingerprint));
  const shownOnes = problems.filter((p, i) => !(mine[i] && known.has(mine[i].fingerprint)));
  const fixed = entries.filter((e) => !found.has(e.fingerprint) && ((checked.has(e.file) && checks.includes(e.check)) || !fs.existsSync(path.resolve(dir, e.file))));
  const gone = new Set(fixed);
  return { shown: shownOnes, hidden: problems.length - shownOnes.length, fixed, kept: entries.filter((e) => !gone.has(e)) };
}
