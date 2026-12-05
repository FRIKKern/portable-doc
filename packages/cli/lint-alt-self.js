// SPDX-License-Identifier: Apache-2.0
// lint's alt-repeated rule (one alt text on images of different sources) and link-self (a link to the doc
// itself, its first heading or the heading of the section it sits in). No file or process access, as
// lint-core.js has none.

import { anchors } from './anchors.js';
import { isPlaceholder } from './lint-link-empty.js';
import { fragment, isRelative, target } from './link-list.js';

const ADDRESS = ['href', 'src', 'poster', 'url'];
const fold = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * alt-repeated's problems, `byPath` every block by path in doc order: each image whose alt text (any case)
 * an image with another source gave first, at its path, naming that first image and its alt. The same
 * source twice is the same picture, so it may keep its words.
 */
export function altRepeatedProblems(byPath, show = String) {
  const first = new Map();
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'image' || typeof b.alt !== 'string' || b.alt.trim() === '' || typeof b.src !== 'string') continue;
    const key = fold(b.alt);
    const seen = first.get(key);
    if (!seen) first.set(key, { path, src: b.src, alt: b.alt.trim(), srcs: new Set([b.src]) });
    else if (!seen.srcs.has(b.src)) {
      seen.srcs.add(b.src);
      out.push({ rule: 'alt-repeated', path, message: `the image ${show(b.src)} has the alt text "${show(seen.alt)}", as does the image ${show(seen.src)} at ${show(seen.path)}, so a screen reader says the same of different pictures; say what this one shows` });
    }
  }
  return out;
}

/**
 * link-self's problems: each link of `linked` (links() of the doc) that takes the reader nowhere: to the doc
 * itself with no #name (# alone, or a relative address naming `fileName`, the doc's own file), to the
 * anchor of the heading of the section it sits in, or to the doc's first heading. `heads` are the doc's
 * headings (lint-core.js headings), `byPath` its blocks by path in doc order. A toc block's links and a
 * block's own address are left alone.
 */
export function linkSelfProblems(heads, linked, byPath, fileName, show = String) {
  if (!linked.length) return [];
  const names = anchors(heads);
  const own = typeof fileName === 'string' ? (fileName.split(/[\\/]/).pop() ?? '') : '';
  // The heading each block sits under: the last one at or before it in doc order.
  const headAt = new Map(heads.map((h, i) => [h.path, i]));
  const section = new Map();
  let current = -1;
  for (const path of byPath.keys()) {
    if (headAt.has(path)) current = headAt.get(path);
    section.set(path, current);
  }
  const out = [];
  for (const l of linked) {
    const b = byPath.get(l.path);
    // A placeholder (#, #!) is link-empty's: it was never meant to lead here.
    if (isPlaceholder(l.href) || !b || b.type === 'toc' || ADDRESS.some((k) => b[k] === l.href)) continue;
    const here = l.href.startsWith('#') || (own !== '' && isRelative(l.href) && target(l.href).replace(/^(?:\.\/)+/, '') === own);
    if (!here) continue;
    const name = fragment(l.href);
    const at = section.get(l.path) ?? -1;
    let where;
    if (name === '') where = 'this doc itself';
    else if (at >= 0 && names[at] === name) where = `the heading of the section it sits in, at ${show(heads[at].path)}`;
    else if (names.length && names[0] === name) where = "the doc's first heading";
    else continue;
    out.push({ rule: 'link-self', path: l.path, message: `the link to ${show(l.href)} points at ${where}, so it takes the reader nowhere; link where its words promise, or remove the link` });
  }
  return out;
}
