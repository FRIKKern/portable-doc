// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: a local image with variants beside it (shot@2x.png, chart-800w.png, see
// image-variants.js) gets a srcset, so phones load small files and retina screens sharp ones. Density variants are
// written as 1x/2x/3x; width variants win when there are both, with sizes from the text column. src stays the
// fallback and width and height stay the original's, so the layout does not shift. A web image, one outside the
// doc's folder, or one whose address has a space, comma, query or fragment is left as it is. Nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { variantFiles } from './image-variants.js';
import { COLUMN_PX } from './render-image-zoom.js';

// The renderer's own image tag: its src is escaped doc text, so the closing quote is the renderer's.
const IMAGE = /<img src="([^"]*)"[^>]*>/g;
// The image hrefs written as src: ./a.png or ../b/c.png, nothing with a scheme, a root, a query or a fragment.
const LOCAL = /^\.{1,2}\/[^\s,?#\\]*$/;

export const SIZES = `(max-width: ${COLUMN_PX}px) 100vw, ${COLUMN_PX}px`;

// A path relative to the doc's folder that leaves it (bundle-import.js's rule).
const leaves = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
const unescape = (s) => s.replace(/&(?:quot|#0*34|#x0*22);/gi, '"').replace(/&(?:#0*39|#x0*27|apos);/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inside = (root, file) => {
  try {
    return !leaves(path.relative(root, fs.realpathSync(file)));
  } catch {
    return false;
  }
};

/** The srcset (and sizes) attributes for the image at `src` in a doc in `folder`, or '' when it has no variants. */
export function srcsetFor(src, folder, width) {
  if (!LOCAL.test(src)) return '';
  let root;
  try {
    root = fs.realpathSync(folder);
  } catch {
    return '';
  }
  const file = path.resolve(root, src);
  if (leaves(path.relative(root, file))) return '';
  const dir = src.slice(0, src.lastIndexOf('/') + 1);
  const ok = (v) => !/[\s,]/.test(v.name) && inside(root, path.join(path.dirname(file), v.name));
  const { density, widths } = variantFiles(file);
  const w = widths.filter(ok);
  if (w.length) {
    const own = /^\d+$/.test(width ?? '') && !w.some((v) => v.w === Number(width)) ? [{ href: src, w: Number(width) }] : [];
    const list = [...own, ...w.map((v) => ({ href: dir + v.name, w: v.w }))].sort((a, b) => a.w - b.w);
    return ` srcset="${escape(list.map((v) => `${v.href} ${v.w}w`).join(', '))}" sizes="${SIZES}"`;
  }
  const x = density.filter(ok);
  if (!x.length) return '';
  return ` srcset="${escape([`${src} 1x`, ...x.map((v) => `${dir}${v.name} ${v.x}x`)].join(', '))}"`;
}

/** The rendered body with a srcset on each local image of the doc in `folder` that has variants beside it. */
export function addSrcset(html, folder) {
  let count = 0;
  const out = html.replace(IMAGE, (tag, src) => {
    if (tag.includes(' srcset=')) return tag;
    const width = / width="(\d+)"/.exec(tag);
    const extra = srcsetFor(unescape(src), folder, width?.[1]);
    if (extra === '') return tag;
    count += 1;
    return `${tag.slice(0, -1)}${extra}>`;
  });
  return { html: out, count };
}
