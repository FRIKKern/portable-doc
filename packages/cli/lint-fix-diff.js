// SPDX-License-Identifier: Apache-2.0
// lint --fix --dry-run and --diff, and check --fix --dry-run: each doc as read against the doc its
// fixes make, through diff's own comparison (diff-core.js) and its listing or its --json object.

import { asDoc, diffDocs } from './diff-core.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

const DIFFS = ['text', 'json'];

/** A bare --diff is --diff=text, as the parser's value flags always take a value; after -- it is a file. */
export const bareDiff = (args) => args.map((a, k) => (a === '--diff' && !args.slice(0, k).includes('--') ? '--diff=text' : a));

/** --diff's value checked: 'text' or 'json', undefined when not given; anything else is a usage error. */
export function diffMode(opts) {
  if (opts.diff !== undefined && !DIFFS.includes(opts.diff)) throw new UsageError(`--diff takes =json or no value, not ${shown(opts.diff)}`);
  if (opts.diff !== undefined && !opts.fix) throw new UsageError('--diff shows what --fix changes, so it goes with --fix');
  if (opts.dryRun && !opts.fix) throw new UsageError('--dry-run shows what --fix would change, so it goes with --fix');
  if (opts.diff === 'json' && !opts.dryRun) throw new UsageError('--diff=json goes with --dry-run; a --fix run prints the problems left there too');
  return opts.diff;
}

/** One doc before its fixes against after them, as diff --json prints it: { equal, from, to, summary, changes }. */
export function fixDiff(before, after, name) {
  const { equal, summary, changes } = diffDocs(asDoc(before), asDoc(after));
  return { equal, from: name, to: `${name} fixed`, summary, changes };
}

/**
 * Prints `rows` (fixDiff results) on stdout: under 'json' the one doc's object, or with `many` a list of
 * every doc's; else diff's listing for each doc that changed, nothing for one that did not.
 */
export async function printFixDiffs(rows, mode, many, io) {
  if (mode === 'json') {
    if (many || rows.length) io.stdout(jsonText(many ? rows : rows[0]));
    return;
  }
  const changed = rows.filter((r) => !r.equal);
  if (!changed.length) return;
  // Imported here: diff's command module pulls in the importers, which only a diff printed needs.
  const { changeLines } = await import('./commands/diff.js');
  io.stdout(changed.map((r) => `${changeLines(r, `${r.from} → ${r.to}`).join('\n')}\n`).join(''));
}
