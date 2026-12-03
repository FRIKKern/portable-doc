// SPDX-License-Identifier: Apache-2.0
// lint --fix and check --fix with --dry-run or --diff: each doc before its fixes against the doc
// after them, printed through portable-doc diff's own listing and JSON (diffDocs and changeLines),
// so a reviewer sees what was, or would be, rewritten.

import { asDoc, diffDocs } from './diff-core.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

// A bare --diff is --diff=text, as the parser's value flags always take a value; after -- it is a file.
export const bareDiff = (args) => args.map((a, k) => (a === '--diff' && !args.slice(0, k).includes('--') ? '--diff=text' : a));

/** --dry-run and --diff go with --fix; --diff takes =json or no value. Throws UsageError. */
export function fixDiffFlags(opts) {
  if (!opts.fix && (opts.dryRun || opts.diff !== undefined)) throw new UsageError(`${opts.dryRun ? '--dry-run' : '--diff'} shows what --fix changes, so it goes with --fix`);
  if (opts.diff !== undefined && !['text', 'json'].includes(opts.diff)) throw new UsageError(`--diff takes =json or no value, not "${shown(opts.diff)}"`);
  if (opts.diff !== undefined && opts.json) throw new UsageError('--diff prints on stdout, so it cannot go with --json');
}

/** One doc's fixes as diff --json's object: the doc as read against the doc fixed. */
export function fixDiff(name, before, after) {
  const result = diffDocs(asDoc(before), asDoc(after));
  return { equal: result.equal, from: name, to: `${name} (fixed)`, summary: result.summary, changes: result.changes };
}

/**
 * Print `diffs` (fixDiff objects) on stdout: with `json` one object for `one` doc, else a list
 * of them all; as text, diff's listing for each doc that changed, nothing for one that did not.
 */
export async function printFixDiffs(diffs, json, one, io) {
  if (json) return io.stdout(jsonText(one ? diffs[0] ?? null : diffs));
  const { changeLines } = await import('./commands/diff.js');
  const text = diffs.filter((d) => !d.equal).map((d) => `${changeLines(d, `${d.from} → ${d.to}`).join('\n')}\n`);
  if (text.length) io.stdout(text.join(''));
}
