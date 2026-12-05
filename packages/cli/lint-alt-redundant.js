// SPDX-License-Identifier: Apache-2.0
// lint's alt-redundant rule: alt text opening "image of", "screenshot of" and the like, which a screen reader
// hears as "image, image of a dashboard", named, and lint --fix takes the opening off. Off until
// portable-doc.json sets lint.altRedundant; the strict profile sets it. No file or process access.

import { eachBlock } from './block-walk.js';

/** The English openings alt-redundant names, unless lint.altRedundantRemove takes some out. */
export const ALT_OPENINGS = ['image of', 'picture of', 'photo of', 'photograph of', 'screenshot of', 'graphic of', 'icon of', 'an image of', 'a picture of', 'a screenshot of'];
/** English alt text that says only that it is an image. */
export const ALT_ALONE = ['image', 'picture', 'screenshot'];

const escape = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const fold = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const english = (lang) => typeof lang !== 'string' || lang.trim() === '' || /^en(?:[-_]|$)/i.test(lang.trim());

/** The keys of lint's options alt-redundant reads, for fixDoc's `prose`. */
export const altRedundantOf = (o) => ({ altRedundant: o?.altRedundant, altRedundantAdd: o?.altRedundantAdd, altRedundantRemove: o?.altRedundantRemove });

// { opening, alone }: the openings as one pattern anchored at the start (null for none) and the alone words, as
// ALT_OPENINGS and ALT_ALONE in an English doc (meta.lang unset or en), none in another, then `add` in and `remove` out.
function words(lang, add, remove) {
  const openings = new Set((english(lang) ? ALT_OPENINGS : []).map(fold));
  const alone = new Set((english(lang) ? ALT_ALONE : []).map(fold));
  for (const w of Array.isArray(add) ? add : []) if (typeof w === 'string' && w.trim() !== '') openings.add(fold(w));
  for (const w of Array.isArray(remove) ? remove : []) {
    if (typeof w !== 'string') continue;
    openings.delete(fold(w));
    alone.delete(fold(w));
  }
  const list = [...openings].sort((a, b) => b.length - a.length).map((w) => w.split(' ').map(escape).join('\\s+'));
  return { opening: list.length ? new RegExp(`^(?:${list.join('|')})(?=\\s|$)`, 'iu') : null, alone };
}

// What `alt` reads as without its opening: { opening, rest } (rest '' when nothing is left), or null when it opens with none.
function split(alt, { opening, alone }) {
  const text = alt.trim();
  if (alone.has(fold(text))) return { opening: text, rest: '' };
  const m = opening?.exec(text);
  return m ? { opening: m[0], rest: text.slice(m[0].length).trim() } : null;
}

// Each image with alt text among `byPath`'s [path, block] pairs, when `on` is true.
function alts(byPath, on, visit) {
  if (on !== true) return;
  for (const [path, b] of byPath) if (b.type === 'image' && typeof b.alt === 'string' && b.alt.trim() !== '') visit(b, path);
}

const emptyMessage = (alt, show) => `the alt text ${show(alt.trim())} says only that it is an image, which a screen reader says already; say what it shows in alt`;

/** alt-redundant's problems among `byPath` (lint's path to block map) when `on` is true: each image alt opening with a phrase a screen reader says already, or only "image". Captions are visible words, so left alone. */
export function altRedundantProblems(byPath, on, lang, add, remove, show = String) {
  const out = [];
  const list = words(lang, add, remove);
  alts(byPath, on, (b, path) => {
    const hit = split(b.alt, list);
    if (!hit) return;
    if (hit.rest === '') return void out.push({ rule: 'alt-redundant', path, message: emptyMessage(b.alt, show) });
    out.push({ rule: 'alt-redundant', path, message: `the alt text opens ${show(`"${hit.opening}"`)}, which a screen reader says already before it; start with what the image shows` });
  });
  return out;
}

/** lint --fix for alt-redundant, in place: each opening taken off and the first letter left capitalised. Alt that would be left empty stays, in `left`. */
export function fixAltRedundant(blocks, { altRedundant, altRedundantAdd, altRedundantRemove, lang } = {}) {
  const fixes = [];
  const left = [];
  const list = words(lang, altRedundantAdd, altRedundantRemove);
  const byPath = [];
  eachBlock(blocks, (b, path) => void byPath.push([path, b]));
  alts(byPath, altRedundant, (b, path) => {
    const hit = split(b.alt, list);
    if (!hit) return;
    if (hit.rest === '') return void left.push({ rule: 'alt-redundant', path, message: emptyMessage(b.alt, String) });
    const alt = hit.rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    fixes.push({ rule: 'alt-redundant', path, message: `${b.alt.trim()} -> ${alt}` });
    b.alt = alt;
  });
  return { fixes, left };
}
