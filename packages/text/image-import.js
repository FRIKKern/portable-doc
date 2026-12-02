// SPDX-License-Identifier: Apache-2.0
// A picture on a line of its own as an image block: a Markdown paragraph that is only ![alt](src),
// or an HTML block of one <img> (a README's <p align="center"><img …></p>). An image among words, a
// linked image or a row of badges is no such paragraph, and stays inline (from-markdown-inline.js).
// An address the import refuses gives no block: the paragraph or HTML block reads as before.
// A picture may also be a base64 data:image URL (png, jpeg, gif, webp or svg), as a pasted screenshot
// is, or as Google Docs' Markdown export writes each image: ![][image1] with [image1]: <data:image/png;base64,…>
// at the end, a reference markdown-it reads to the same image. `portable-doc import -o` writes each
// out as a file beside the doc (packages/cli/data-images.js).

import { attr, flattenText, parser, WORDS_ONLY } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

// A character reference, as markdown-it matches one (from-markdown-inline.js).
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
// A tag, its quoted attribute values skipped, so `alt="a>b"` stays in it.
export const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
// One attribute: its name, and its value double-quoted, single-quoted or bare.
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// The tags that may wrap the one <img>, as a README centres a logo.
const WRAPS = new Set(['p', 'div', 'center']);
// The longest HTML block read for a picture: one <img> is short, and a cap keeps a long block of
// unclosed tags from costing the tag scan a pass per '<'.
export const MAX_HTML = 4096;

// A base64 data:image URL a picture block keeps; any other data: URL is refused as before.
export const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,([a-z0-9+/=\s]*)$/i;
const imageUrl = (src) => (typeof src === 'string' && DATA_IMAGE.test(src) ? src : safeUrl(src));

const block = (src, alt, size = {}) => {
  const url = imageUrl(src);
  if (url === null) return null;
  return [{ type: 'image', src: url, ...(alt ? { alt } : {}), ...size }];
};

/**
 * A paragraph node that is one image and nothing else as [image block], else null. Its alt is the
 * label's words only, as the inline image's (from-markdown-inline.js imageAlt).
 */
export function loneImage(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 1 || runs[0].type !== 'image') return null;
  return block(attr(runs[0], 'src'), flattenText(runs[0].children, undefined, WORDS_ONLY));
}

const decode = (value) => value.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
// A width or height: a whole number as a number, any other value as written.
const length = (value) => (/^\d{1,9}$/.test(value) ? Number(value) : value);

/** A tag's attributes (what TAG matched after its name) as a Map of lower-case name to decoded, trimmed value; the first of a name wins. */
export function attrsOf(raw) {
  const attrs = new Map();
  for (const a of raw.matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (!attrs.has(key)) attrs.set(key, decode(a[2] ?? a[3] ?? a[4] ?? '').trim());
  }
  return attrs;
}

/**
 * An HTML block that holds one <img> with a src, maybe in <p>, <div> or <center> tags, and no text,
 * as [image block] with its src, alt, width and height; else null.
 */
export function htmlImage(html) {
  const s = str(html);
  if (s.length > MAX_HTML) return null;
  let img = null;
  let at = 0;
  for (const m of s.matchAll(TAG)) {
    if (s.slice(at, m.index).trim() !== '') return null;
    at = m.index + m[0].length;
    const name = m[2].toLowerCase();
    if (name === 'img' && !m[1] && img === null) img = m[3];
    else if (!WRAPS.has(name)) return null;
  }
  if (img === null || s.slice(at).trim() !== '') return null;
  const attrs = attrsOf(img);
  const size = {};
  for (const key of ['width', 'height']) if (attrs.get(key)) size[key] = length(attrs.get(key));
  return block(attrs.get('src') ?? '', (attrs.get('alt') ?? '').replace(/\s+/g, ' '), size);
}
