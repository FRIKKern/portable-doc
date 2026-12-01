// SPDX-License-Identifier: Apache-2.0
// A Markdown paragraph that is only an image, or an HTML block of one <img> and nothing else, as
// an image block. Anything else (an image among words, a linked image, a row of badges, an
// address safeUrl refuses) is null, and from-markdown.js reads it as before.

import { attr, flattenText, parser, WORDS_ONLY } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

// The tags an HTML block may wrap its one <img> in; any other tag, or any text, is not an image.
const WRAPPERS = new Set(['p', 'div', 'center', 'span', 'figure']);
// One <img> in a wrapper or two is short; a longer block is read as before, and never scanned.
const MAX_HTML = 2000;
// A tag at the sticky index: its slash, its name and its attributes, a quoted value holding '>' too.
const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/iy;
const ATTR = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));

/** The image block a paragraph or HTML block node is, as a list of one, or null. */
export function imageBlock(node) {
  const block = node.type === 'paragraph' ? markdownImage(node) : node.type === 'html_block' ? htmlImage(str(node.tok.content)) : null;
  return block ? [block] : null;
}

// An image of a safe address; an empty alt is left out, as `![](src)` writes none.
function image(src, alt, size = {}) {
  const url = safeUrl(src);
  if (url === null) return null;
  return { type: 'image', src: url, ...(alt ? { alt } : {}), ...size };
}

// A paragraph of one image node: its alt is its label's words only, as inline import reads it.
function markdownImage(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 1 || runs[0].type !== 'image') return null;
  return image(attr(runs[0], 'src'), flattenText(runs[0].children, undefined, WORDS_ONLY));
}

// HTML of one <img>, in wrapper tags only, with nothing but white space between them.
function htmlImage(html) {
  if (html.length > MAX_HTML) return null;
  let img = null;
  for (let i = 0; ; ) {
    while (i < html.length && /\s/.test(html[i])) i++;
    if (i === html.length) break;
    TAG.lastIndex = i;
    const m = TAG.exec(html);
    if (!m) return null;
    const name = m[2].toLowerCase();
    if (name === 'img' && !m[1] && img === null) img = m[3];
    else if (!WRAPPERS.has(name)) return null;
    i = TAG.lastIndex;
  }
  if (img === null) return null;
  const attrs = new Map();
  for (const [, key, ...values] of img.matchAll(ATTR)) {
    const k = key.toLowerCase();
    if (!attrs.has(k)) attrs.set(k, decode(values.find((v) => v !== undefined) ?? ''));
  }
  const size = {};
  for (const k of ['width', 'height']) {
    const v = attrs.get(k)?.trim();
    if (v) size[k] = /^\d{1,6}$/.test(v) ? Number(v) : v;
  }
  return image(attrs.get('src') ?? '', (attrs.get('alt') ?? '').replace(/\s+/g, ' ').trim(), size);
}
