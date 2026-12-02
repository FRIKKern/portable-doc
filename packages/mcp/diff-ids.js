// SPDX-License-Identifier: Apache-2.0
// The diff tool's reply, and apply_ops' diff: the changes portable-doc diff --json gives
// between two docs, with or without their block ids (diff --ignore-ids), or as text, markdown or
// html, what diff --text, --markdown and --html print for two files named a and b.

import { asDoc, diffDocs, withoutIds } from '../cli/diff-core.js';
import { htmlView, markdownView, textView } from '../cli/commands/diff.js';
import { blockId } from '../cli/diff-shared.js';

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

/** The views the diff tool and apply_ops' diff take; rows is the reply above. */
export const VIEWS = ['rows', 'text', 'markdown', 'html'];
const NAMES = ['a', 'b'];

/**
 * { same, text | markdown | html }: what portable-doc diff --text, --markdown or --html prints for two
 * files named a and b. text compares plain text, so ids never count and same means the text is the same;
 * it is { long } for a side over diff --text's line limit. markdown is '' for the same docs.
 */
export function diffView(a, b, ignoreIds, view) {
  const sides = [asDoc(a), asDoc(b)];
  if (view === 'text') {
    const { long, lines } = textView(sides, NAMES);
    return long ? { long } : { same: !lines.length, text: lines.length ? `${lines.join('\n')}\n` : '' };
  }
  const [x, y] = ignoreIds ? sides.map(withoutIds) : sides;
  const result = diffDocs(x, y);
  return view === 'markdown' ? { same: result.equal, markdown: markdownView(result, NAMES) } : { same: result.equal, html: htmlView(result, x, y, NAMES) };
}
