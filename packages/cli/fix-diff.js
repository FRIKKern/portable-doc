// SPDX-License-Identifier: Apache-2.0
// `lint --fix --dry-run`, `lint --fix --diff` and `check --fix --dry-run`: what the fixes change in each
// doc, printed as `portable-doc diff` prints it, through diff-core.js and diff's own listing.

import { asDoc, diffDocs } from './diff-core.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

const DIFFS = ['text', 'json'];

/** A bare --diff is --diff=text, as the parser's value flags always take a value; after -- it is a file. */
export const bareDiff = (args) => args.map((a, k) => (a === '--diff' && !args.slice(0, k).includes('--') ? '--diff=text' : a));

/** --diff's value checked: 'text' or 'json', undefined when not given; anything else is a usage error. */
export function diffMode(value) {
  if (value !== undefined && !DIFFS.includes(value)) throw new UsageError(`--diff takes =json or no value, not ${shown(value)}`);
  return value;
}

/**
 * Prints each { name, before, after } doc pair as diff prints it: with mode 'text' the listing of each doc
 * that changed (nothing for one that did not); with 'json' diff --json's object, one per doc, in a list
 * unless `one`. Returns true when any doc changed.
 */
export async function printFixDiffs(pairs, mode, io, one) {
  const { changeLines } = await import('./commands/diff.js');
  const diffs = pairs.map(({ name, before, after }) => ({ names: [name, `${name} fixed`], result: diffDocs(asDoc(before), asDoc(after)) }));
  if (mode === 'json') {
    const rows = diffs.map(({ names, result }) => ({ equal: result.equal, from: names[0], to: names[1], summary: result.summary, changes: result.changes }));
    io.stdout(jsonText(one && rows.length === 1 ? rows[0] : rows));
  } else {
    const text = diffs.filter((d) => !d.result.equal).map((d) => `${changeLines(d.result, `${d.names[0]} → ${d.names[1]}`).join('\n')}\n`).join('');
    if (text) io.stdout(text);
  }
  return diffs.some((d) => !d.result.equal);
}
