// The playground Outline's Copy contents: a table of contents, a nested Markdown list linking each
// heading's anchor, the same text `portable-doc outline --markdown` prints. That command reads files,
// so its toc is written again here; scripts/playground-contents.test.mjs holds the two equal.
import { anchors } from '../../packages/cli/anchors.js';

// Link text with Markdown's link brackets and backslash escaped, on one line.
const linkText = (text) => text.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');

// An anchor as a link target: spaces and parentheses, which would end it, percent-encoded.
const href = (id) => id.replace(/\s/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** headingsOf's rows as a Markdown table of contents, two spaces deeper per level below the top one present; '' for none. */
export function contentsOf(headings) {
  const ids = anchors(headings);
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  return headings.map((h, i) => `${'  '.repeat(h.level - top)}- [${linkText(h.text) || ids[i]}](#${href(ids[i])})\n`).join('');
}
