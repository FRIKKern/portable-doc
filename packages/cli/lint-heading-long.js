// SPDX-License-Identifier: Apache-2.0
// heading-long: a heading of more words than lint.maxHeadingWords, which makes a long contents entry,
// a long #anchor that breaks when one word changes, and an outline nobody can scan. No file or
// process access, so the playground and MCP run it as the CLI does.

import { wordCount } from './doc-stats.js';

/** The most words a heading may have, unless portable-doc.json's lint.maxHeadingWords says otherwise. */
export const MAX_HEADING_WORDS = 12;
/** lint.maxHeadingWords' least and greatest value. */
export const HEADING_WORDS_RANGE = [3, 50];

/**
 * heading-long's problems over `heads` (lint-core.js headings(blocks)): each heading of more than `max` words, counted
 * as doc-stats counts them. The title block, an h1 that is the doc's first block, is left alone, as is the doc's own title, which is no heading.
 */
export function headingLongProblems(heads, max = MAX_HEADING_WORDS) {
  const out = [];
  for (const h of heads) {
    if (h.level === 1 && h.path === '/blocks/0') continue;
    const n = wordCount(h.text);
    if (n > max) out.push({ rule: 'heading-long', path: h.path, message: `the h${h.level} heading has ${n} words, more than ${max}, so its contents entry, outline line and #anchor run long; shorten it, and give it an id first if links reach its anchor` });
  }
  return out;
}
