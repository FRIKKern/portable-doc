// SPDX-License-Identifier: Apache-2.0
// A GitHub alert's title, as toMarkdown(doc, { callouts: 'github' }) writes it: the marker alone on
// the quote's first line, then one bold run that is the rest of the paragraph. `> [!tip] **Hi**` on
// one line, round-trip mode's form for bold content, has no line break and keeps it as content.

import { flattenText } from './from-markdown-inline.js';
import { str } from './util.js';

const MARKER = /^\[!\w+\][+-]?[ \t]*$/;

/** The title of the callout whose quote's first child is `node`, else null. */
export function alertTitle(node) {
  if (node?.type !== 'paragraph' || node.children.length !== 1) return null;
  const runs = node.children[0].children ?? [];
  let at = 0;
  let head = '';
  while (runs[at]?.type === 'text') head += str(runs[at++].tok.content);
  if (!MARKER.test(head) || runs[at]?.type !== 'softbreak') return null;
  if (runs.length !== at + 2 || runs[at + 1].type !== 'strong') return null;
  const title = flattenText([runs[at + 1]]).replace(/\s+/g, ' ').trim();
  return title === '' ? null : title;
}
