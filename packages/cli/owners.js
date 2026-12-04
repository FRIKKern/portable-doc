// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's owners: who owns each doc, as CODEOWNERS says it (the last matching entry wins), for
// check, lint, report and the owners command alike. Names are shown as written; nothing is looked up or sent.

import fs from 'node:fs';
import path from 'node:path';
import { globRegex } from './config.js';

/** The name problems with no owner are grouped under. */
export const UNOWNED = 'Unowned';

/**
 * `config`'s owners as one function: a doc's file (from the working folder) to its owners, [] for none. An entry's
 * path is a glob from the config's folder, read as exclude's are: it matches the doc's path or a folder on it.
 */
export function ownersOf(config) {
  const entries = (config?.owners ?? []).map((o) => ({ glob: globRegex(o.path.replace(/^\.\//, '').replace(/\/+$/, '')), owners: o.owners }));
  return (file) => {
    if (!entries.length || !file || file === '-') return [];
    let at = path.resolve(file);
    try {
      at = path.join(fs.realpathSync(path.dirname(at)), path.basename(at));
    } catch {
      // a doc not on disk (stdin's --stdin-filename) is placed where it is named
    }
    const rel = path.relative(config.dir, at).split(path.sep).join('/');
    if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return [];
    const parts = rel.split('/');
    const steps = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    for (let i = entries.length - 1; i >= 0; i--) if (steps.some((s) => entries[i].glob.test(s))) return entries[i].owners;
    return [];
  };
}

/** Every owner `config` names, A to Z, each once. */
export const ownerNames = (config) => [...new Set((config?.owners ?? []).flatMap((o) => o.owners))].sort();

/**
 * `rows` ({ file, ... }) grouped by the owners `whose(file)` gives: [{ owner, docs, rows }], owners A to Z then
 * Unowned; a row with two owners is under each. `docs` counts the distinct files.
 */
export function byOwner(rows, whose) {
  const groups = new Map();
  for (const row of rows) {
    const owners = whose(row.file);
    for (const owner of owners.length ? owners : [UNOWNED]) {
      if (!groups.has(owner)) groups.set(owner, []);
      groups.get(owner).push(row);
    }
  }
  const order = [...groups.keys()].filter((o) => o !== UNOWNED).sort();
  if (groups.has(UNOWNED)) order.push(UNOWNED);
  return order.map((owner) => ({ owner, docs: new Set(groups.get(owner).map((r) => r.file)).size, rows: groups.get(owner) }));
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** byOwner's groups as text: a line per owner with its counts, then its rows as `line` writes them, indented. */
export const ownerText = (groups, line) => groups.map((g) => `${g.owner}: ${plural(g.rows.length, 'problem')} in ${plural(g.docs, 'doc')}\n${g.rows.map((r) => `  ${line(r)}`).join('')}`).join('');
