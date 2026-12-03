// SPDX-License-Identifier: Apache-2.0
// lint --fix --dry-run and --diff, and check --fix --dry-run: each doc before its fixes against
// the fixed doc, compared by diff's own diffDocs and printed by its own listing, not a copy.

import { asDoc, diffDocs } from './diff-core.js';
import { jsonText } from './shared.js';

/** A bare --diff is --diff=text, as the parser's value flags always take a value; after -- it is a file. */
export const bareDiff = (args) => args.map((a, k) => (a === '--diff' && !args.slice(0, k).includes('--') ? '--diff=text' : a));

/** One doc's fixes as diff --json's object, `name` the doc's shown name: { equal, from, to, summary, changes }. */
export function fixDiff(name, before, after) {
  const { equal, summary, changes } = diffDocs(asDoc(before), asDoc(after));
  return { equal, from: name, to: `${name} fixed`, summary, changes };
}

/** The listing diff prints for fixDiff objects, the ones that changed only: '' when none did. */
export async function fixDiffText(diffs) {
  // Imported here: commands/diff.js loads the importers, which only a diff needs.
  const { changeLines } = await import('./commands/diff.js');
  return diffs.filter((d) => !d.equal).map((d) => `${changeLines(d, `${d.from} → ${d.to}`).join('\n')}\n`).join('');
}

/** --diff's output for fixDiff objects: the listing, or under =json one doc's object (`one`), else a list of those that changed. */
export async function fixDiffOut(diffs, json, one) {
  if (!json) return fixDiffText(diffs);
  return jsonText(one && diffs.length ? diffs[0] : diffs.filter((d) => !d.equal));
}
