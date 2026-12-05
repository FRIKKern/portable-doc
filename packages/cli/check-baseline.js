// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --baseline`: a docs repo's problems accepted as they are, so a new lint rule or
// budget can be turned on without fixing everything first. A baseline file is the JSON list
// --write-baseline writes, one { file, check, rule, path, fingerprint } per problem; the fingerprint
// is --gitlab's, from the file, rule and block path, so moving a block down a few lines keeps it.

import path from 'node:path';
import { MAX_ASSET_BYTES, readInside } from './inside-folder.js';
import { shown } from './words.js';

const isEntry = (e) => typeof e === 'object' && e !== null && !Array.isArray(e) && typeof e.fingerprint === 'string' && typeof e.file === 'string' && typeof e.check === 'string';

/** The entries in baseline file `file`, or { error } in plain words when it cannot be read or is not a baseline. */
export function readBaseline(file) {
  let data;
  try {
    // As itself in its folder by real path: a baseline that is a symlink out of it is not read.
    data = JSON.parse(readInside(path.dirname(path.resolve(file)), path.resolve(file), { encoding: 'utf8', max: MAX_ASSET_BYTES }));
  } catch (error) {
    // Not the parser's message: it quotes the file's first bytes, and a config can name any file as its baseline.
    const why = error instanceof SyntaxError ? 'not JSON' : shown(error.message);
    return { error: `${shown(file)}: cannot be read as a baseline (${why}); check --write-baseline ${shown(file)} writes one` };
  }
  return baselineOf(data, file);
}

/** The entries in `data`, a baseline's parsed JSON, or { error } in plain words naming it as `name` when it is not one. */
export function baselineOf(data, name) {
  if (!Array.isArray(data) || !data.every(isEntry)) return { error: `${shown(name)}: a baseline is a list of { file, check, rule, path, fingerprint }, as check --write-baseline writes it` };
  return { entries: data };
}

/** The baseline entries for `problems`, each with its fingerprint from `prints`; a file it could not read has none. */
export const entriesOf = (problems, prints) => problems.flatMap((p, i) => (p.check === 'read' ? [] : [{ file: p.file, check: p.check, rule: p.rule, path: p.path, fingerprint: prints[i] }]));

/**
 * `problems` held against baseline `entries`: { kept, hidden, fixed }, where kept are the problems not in it, hidden
 * how many are, and fixed the entries that no longer occur, among the files read (`names`) and the checks run.
 */
export function applyBaseline(problems, prints, entries, names, checks) {
  const known = new Set(entries.map((e) => e.fingerprint));
  const now = new Set(prints);
  const kept = problems.filter((p, i) => p.check === 'read' || !known.has(prints[i]));
  const fixed = entries.filter((e) => names.has(e.file) && checks.includes(e.check) && !now.has(e.fingerprint));
  return { kept, hidden: problems.length - kept.length, fixed };
}

/** A fixed entry as a line: where the problem was and what to run. */
export const fixedLine = (e) => `${e.file}: ${e.check} ${e.rule} at ${shown(e.path) || '(root)'}: fixed; --prune-baseline drops it from the baseline\n`;
