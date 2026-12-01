// SPDX-License-Identifier: Apache-2.0
// A GitHub alert's title, as toMarkdown's callouts: 'github' writes one: the marker alone on the
// quote's first line, and the rest of that paragraph one bold run of plain text under it.

const MARKER_ALONE = /^\[!\w+\][+-]?[ \t]*$/;
const PLAIN = new Set(['text', 'text_special']);

/**
 * The title in a callout's first paragraph node (markdown-it, as `tree` builds it), or null when
 * the marker has text on its own line or the rest of the paragraph is not one bold run of text.
 */
export function alertTitle(para) {
  if (para?.type !== 'paragraph') return null;
  const kids = para.children.length === 1 && para.children[0].type === 'inline' ? para.children[0].children : para.children;
  const brk = kids.findIndex((n) => n.type === 'softbreak');
  if (brk < 1 || kids.length !== brk + 2) return null;
  const head = kids.slice(0, brk);
  if (!head.every((n) => PLAIN.has(n.type)) || !MARKER_ALONE.test(head.map((n) => n.tok.content).join(''))) return null;
  const bold = kids[brk + 1];
  if (bold.type !== 'strong' || !bold.children.length || !bold.children.every((n) => PLAIN.has(n.type))) return null;
  const title = bold.children.map((n) => n.tok.content).join('').trim();
  return title === '' ? null : title;
}
