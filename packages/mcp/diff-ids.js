// SPDX-License-Identifier: Apache-2.0
// The diff tool's reply, and apply_ops' diff: the changes portable-doc diff --json gives
// between two docs, with or without their block ids (diff --ignore-ids), or what diff --text, --markdown
// or --html prints for them.

import { asDoc, diffDocs, withoutIds } from '../cli/diff-core.js';
import { blockId } from '../cli/diff-shared.js';
import { htmlPage, markdownLines, textLines } from '../cli/commands/diff.js';

/**
 * { same, summary, changes } between docs a and b (objects with a blocks array, or blocks arrays).
 * With ignoreIds, blocks match and compare with every id left out, nested ones too, so a doc whose
 * ids were filled again gives same: true; each change still names its block's id from the doc sent:
 * a removed block's from a, any other's from b.
 */
export function diffReply(a, b, ignoreIds = false) {
  const sides = [asDoc(a), asDoc(b)];
  if (!ignoreIds) {
    const { equal, summary, changes } = diffDocs(sides[0], sides[1]);
    return { same: equal, summary, changes };
  }
  const { equal, summary, changes } = diffDocs(withoutIds(sides[0]), withoutIds(sides[1]));
  for (const c of changes) if (c.kind !== 'doc') c.id = c.to === null ? blockId(sides[0].blocks[c.from]) : blockId(sides[1].blocks[c.to]);
  return { same: equal, summary, changes };
}

/** The views the diff tool and apply_ops' diff give: today's change rows, or what diff --text, --markdown or --html prints. */
export const VIEWS = ['rows', 'text', 'markdown', 'html'];
// The two sides' names where the CLI prints file names.
const NAMES = ['a', 'b'];

/**
 * The diff of docs a and b in one view. rows: diffReply. text, markdown, html: { same, text | markdown | html },
 * exactly what portable-doc diff --text, --markdown or --html prints for files named a and b (with --ignore-ids
 * when ignoreIds); text and markdown are '' when same. A side past diff --text's line limit gives { error }.
 */
export function diffView(a, b, view = 'rows', ignoreIds = false) {
  if (view === 'rows') return diffReply(a, b, ignoreIds);
  const docs = [asDoc(a), asDoc(b)];
  if (view === 'text') {
    const { long, lines } = textLines(docs, NAMES);
    if (long) return { error: long.join('; ') };
    return { same: lines.length === 0, text: lines.length ? `${lines.join('\n')}\n` : '' };
  }
  const [x, y] = ignoreIds ? docs.map(withoutIds) : docs;
  const result = diffDocs(x, y);
  if (view === 'html') return { same: result.equal, html: htmlPage(result, x, y, NAMES) };
  return { same: result.equal, markdown: result.equal ? '' : `${markdownLines(result, NAMES).join('\n')}\n` };
}
