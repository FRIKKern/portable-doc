// SPDX-License-Identifier: Apache-2.0
// A block that is only a picture, read as an image block: a paragraph of one Markdown image, or
// an HTML block of one <img> in wrapper tags (<p align="center"><img …></p>). An image among
// words, a linked image, a row of badges, an address safeUrl refuses, or any other HTML gives
// null, and the block is read as before.

import { WORDS_ONLY, attr, flattenText, parser } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

// A picture's HTML block is a line or two; a longer one is read as before, so the scan stays small.
const MAX_HTML = 2000;
const WRAPPERS = new Set(['p', 'div', 'center']);
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

// The image block, or null when the address is refused. An empty alt is left out.
function image(src, alt, size = {}) {
  const url = safeUrl(src);
  if (url === null) return null;
  return { type: 'image', src: url, ...(alt ? { alt } : {}), ...size };
}

// A paragraph whose only inline node is an image: its alt is its words only, as inline reads it.
function markdownImage(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && c.tok.content === ''));
  if (runs.length !== 1 || runs[0].type !== 'image') return null;
  return image(attr(runs[0], 'src'), flattenText(runs[0].children, undefined, WORDS_ONLY));
}

// An <img> tag's attributes, lower-cased names, entities decoded (a backslash in HTML is literal).
function attrsOf(source) {
  const out = {};
  for (const m of source.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    if (!Object.hasOwn(out, name)) out[name] = (m[2] ?? m[3] ?? m[4] ?? '').replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
  }
  return out;
}

// A width or height: a number when it is only digits, else as written; blank gives none.
function sizeOf(attrs) {
  const out = {};
  for (const key of ['width', 'height']) {
    const v = str(attrs[key]).trim();
    if (v !== '') out[key] = /^\d+$/.test(v) ? Number(v) : v;
  }
  return out;
}

// HTML that is one <img>, wrapper tags and white space, and nothing else: no words, no link.
function htmlImage(html) {
  const s = str(html);
  if (s.length > MAX_HTML) return null;
  let img = null;
  for (const [, close, name, rest] of s.matchAll(TAG)) {
    const tag = name.toLowerCase();
    if (tag === 'img' && !close && img === null) img = attrsOf(rest);
    else if (!WRAPPERS.has(tag)) return null;
  }
  if (img === null || s.replace(TAG, '').trim() !== '') return null;
  return image(str(img.src), str(img.alt), sizeOf(img));
}

/** The image block a paragraph or HTML block holds and nothing else, as [block], else null. */
export function imageBlock(node) {
  const block = node.type === 'paragraph' ? markdownImage(node) : node.type === 'html_block' ? htmlImage(node.tok.content) : null;
  return block ? [block] : null;
}
