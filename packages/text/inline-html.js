// SPDX-License-Identifier: Apache-2.0
// Inline HTML that has a Markdown form, as READMEs write it: <a href>, <b>, <strong>, <i>, <em>,
// <code>, <del>, <s> and <strike>. from-markdown-inline.js reads each one that is closed in the
// same inline run as the link or mark its Markdown form gives; one never closed keeps its words
// alone, as every other inline tag does.

/** Each tag's PortableDoc node: a mark, 'code', or 'link' (an <a>, through safeUrl). */
export const HTML_MARKS = Object.freeze({
  a: 'link', b: 'strong', strong: 'strong', i: 'em', em: 'em', code: 'code', del: 'strikethrough', s: 'strikethrough', strike: 'strikethrough',
});

/**
 * The HTML_MARKS tag an html_inline token opens or closes, as { name, close, attrs }, or null: any
 * other tag, and one that closes itself (<b/>). A quoted attribute value may hold a '>'.
 */
export function markTag(content) {
  const m = /^<(\/?)([a-z]+)(?=[\s/>])([\s\S]*?)(\/?)>$/i.exec(String(content).trim());
  if (!m || m[4]) return null;
  const name = m[2].toLowerCase();
  return Object.hasOwn(HTML_MARKS, name) ? { name, close: m[1] === '/', attrs: m[3] } : null;
}

// One attribute: its name, then its value quoted or bare, if it has one. A quoted value is read
// whole, so `href=` written inside another attribute's value is never taken for one.
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** The first href in a tag's attributes, as written (entities not decoded), or null when it has none. */
export function hrefOf(attrs) {
  for (const m of String(attrs ?? '').matchAll(ATTR)) {
    if (m[1].toLowerCase() === 'href') return m[2] ?? m[3] ?? m[4] ?? '';
  }
  return null;
}

/**
 * Where each opening tag in one inline run closes: a Map from its index to its close's, given each
 * node's markTag (or null). An opening and a closing tag of one name pair by depth, as a browser
 * pairs them; a close with no open one before it, and an open one never closed, pair with nothing.
 * Linear.
 */
export function pairs(tags) {
  const open = new Map(); // name → the indexes of its tags not yet closed
  const out = new Map();
  tags.forEach((tag, i) => {
    if (!tag) return;
    if (!open.has(tag.name)) open.set(tag.name, []);
    const stack = open.get(tag.name);
    if (!tag.close) stack.push(i);
    else if (stack.length) out.set(stack.pop(), i);
  });
  return out;
}
