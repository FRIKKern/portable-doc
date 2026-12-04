// SPDX-License-Identifier: Apache-2.0
// Open Graph and Twitter card <meta> tags for a rendered page, so a link to it shared in a chat shows a card:
// title, a 160-character excerpt, the first image and the page's own address. render --standalone writes them,
// render --template fills {{social}} with them. A value the doc has not is left out, never written empty.

import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const WEB = /^https?:\/\//i;

/** `base` as a URL when it is a whole http or https address, else null. */
export function baseUrl(base) {
  try {
    const url = new URL(base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

// A src as a whole http or https address: as it is when it is one, made full against `base` when relative,
// else null (no base, or another scheme such as data:).
function fullSrc(src, base) {
  if (typeof src !== 'string' || src.trim() === '') return null;
  if (WEB.test(src)) return src;
  if (!base || /^[a-z][a-z0-9+.-]*:/i.test(src)) return null;
  const url = new URL(src, base);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

/** The page's image: meta.image, else the first image block's src, made whole as fullSrc does; null when none. */
export function socialImage(doc, base) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  if (typeof meta.image === 'string' && meta.image.trim() !== '') return fullSrc(meta.image, base);
  const image = blocksOf(doc).find((b) => isMap(b) && b.type === 'image' && typeof b.src === 'string' && b.src.trim() !== '');
  return image ? fullSrc(image.src, base) : null;
}

/**
 * The og: and twitter: <meta> lines for `doc` shown as `title`, one per line, each value attribute-escaped.
 * `base` (a --base-url, already checked) makes a relative image src full and, with `output` (the file
 * written, its name joined to the base), gives og:url; without output og:url is the base itself.
 */
export function socialTags(doc, { title, base, output } = {}) {
  const baseHref = base ? baseUrl(String(base)) : null;
  const description = toExcerpt(blocksOf(doc), { chars: 160 });
  const image = socialImage(doc, baseHref);
  const { lang } = pageLang(doc);
  const url = baseHref ? (output ? new URL(encodeURIComponent(path.basename(output)), baseHref).href : baseHref.href) : null;
  const tags = [
    ['property', 'og:type', 'article'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:image', image],
    ['property', 'og:url', url],
    ['property', 'og:locale', lang && lang.replace(/-/g, '_')],
    ['name', 'twitter:card', image ? 'summary_large_image' : 'summary'],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', description],
    ['name', 'twitter:image', image],
  ];
  return tags
    .filter(([, , value]) => typeof value === 'string' && value.trim() !== '')
    .map(([attr, key, value]) => `<meta ${attr}="${key}" content="${esc(value)}">`)
    .join('\n');
}

/** A doc's meta.keywords: its non-blank strings (a list, or one comma-separated string), trimmed, each once. */
export function keywordsOf(doc) {
  const value = isMap(doc) && isMap(doc.meta) ? doc.meta.keywords : undefined;
  const list = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value.filter((k) => typeof k === 'string') : [];
  return [...new Set(list.map((k) => k.trim()).filter(Boolean))];
}

/** The <meta name="keywords"> line for `doc`'s meta.keywords, attribute-escaped; '' when it has none. */
export function keywordsTag(doc) {
  const keywords = keywordsOf(doc);
  return keywords.length ? `<meta name="keywords" content="${esc(keywords.join(', '))}">` : '';
}
