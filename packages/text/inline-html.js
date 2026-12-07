// SPDX-License-Identifier: Apache-2.0
// Inline HTML that READMEs write for links and marks (<a href>, <b>, <i>, <code>, ...), read as
// the nodes their Markdown forms give. A tag pairs with its close within one inline run, by depth:
// a close takes the nearest open of its name, and an open between them never closed keeps
// today's reading (the tag dropped, its words kept). Tags inside a raw <script> or <style> never
// pair, as their text is skipped (from-markdown-inline.js rawTag).

import { str } from './util.js';

// Each tag read, and the markdown-it node type its Markdown form gives; <code> is its own.
const MARKS = { a: 'link', b: 'strong', strong: 'strong', i: 'em', em: 'em', del: 's', s: 's', strike: 's', code: 'code_html' };
const OPEN = /^<([a-z]+)((?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?)>$/i;
const CLOSE = /^<\/([a-z]+)\s*>$/i;
const ATTR = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** The mark tag an html_inline token opens or closes: { name, close, href, title }, or null. */
function markTag(node) {
  const s = str(node.tok.content).trim();
  const close = CLOSE.exec(s);
  const m = close ?? OPEN.exec(s);
  const name = m?.[1].toLowerCase();
  if (!m || !Object.hasOwn(MARKS, name)) return null;
  if (close) return { name, close: true };
  // The first href and title win, as in a browser; a quoted value is never read as a name.
  let href;
  let title;
  if (name === 'a') {
    for (const a of m[2].matchAll(ATTR)) {
      const key = a[1].toLowerCase();
      if (key === 'href' && href === undefined) href = a[2] ?? a[3] ?? a[4] ?? '';
      else if (key === 'title' && title === undefined) title = a[2] ?? a[3] ?? a[4] ?? '';
    }
  }
  return { name, close: false, href, title };
}

/**
 * One inline run's nodes, with each paired tag and the nodes between taken into one node
 * { type, tok, children }, as tree() gives a Markdown mark; a link's tok gives its href, entities
 * decoded by `decode`. `skip` is rawTag. Iterative; the nodes as given when no tag pairs.
 */
export function pairTags(nodes, skip, decode) {
  const closeAt = new Map(); // where each paired open is → where its close is
  const open = []; // the opens not yet closed, in order
  const byName = new Map(); // each name's opens; one no longer in `open` is dropped when met
  let skipping = null;
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].type !== 'html_inline') continue;
    const was = skipping;
    skipping = skip(nodes[i], skipping);
    const tag = was || skipping ? null : markTag(nodes[i]);
    if (!tag) continue;
    if (!byName.has(tag.name)) byName.set(tag.name, []);
    const mine = byName.get(tag.name);
    if (!tag.close) {
      const entry = { at: i, pos: open.length };
      open.push(entry);
      mine.push(entry);
      continue;
    }
    while (mine.length && open[mine.at(-1).pos] !== mine.at(-1)) mine.pop();
    const entry = mine.pop();
    if (!entry) continue;
    closeAt.set(entry.at, i);
    open.length = entry.pos; // the opens inside it, never closed, stay as today
  }
  if (!closeAt.size) return nodes;
  const root = { children: [] };
  const stack = [root];
  for (let i = 0; i < nodes.length; i++) {
    if (closeAt.has(i)) {
      const { name, href, title } = markTag(nodes[i]);
      const url = href === undefined ? '' : decode(href);
      const tip = title === undefined ? '' : decode(title);
      const tok = { content: '', attrGet: (key) => (key === 'href' ? url : key === 'title' ? tip : null) };
      const node = { type: MARKS[name], tok, children: [], end: closeAt.get(i) };
      stack.at(-1).children.push(node);
      stack.push(node);
    } else if (stack.at(-1).end === i) stack.pop();
    else stack.at(-1).children.push(nodes[i]);
  }
  return root.children;
}
