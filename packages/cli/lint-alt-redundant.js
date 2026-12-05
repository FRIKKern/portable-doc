// SPDX-License-Identifier: Apache-2.0
// alt-redundant: alt text that opens on "Image of", "Screenshot of" and the like, or is only "image", which
// screen readers already announce ("image, image of a dashboard"). Off until lint.altRedundant is true; the
// strict profile sets it. lint.altRedundantAdd and lint.altRedundantRemove change the English phrase list.
// lint --fix takes the phrase off and capitalises what is left; alt that would be left empty is kept, named
// as image-alt would name it. Captions are visible text and not checked. No file or process access, as
// lint-core.js has none.

import { eachBlock } from './block-walk.js';

/** The phrases alt-redundant names at the start of alt text, longest first when matched. */
export const ALT_PREFIXES = ['image of', 'picture of', 'photo of', 'photograph of', 'screenshot of', 'graphic of', 'icon of', 'an image of', 'a picture of', 'a screenshot of'];
/** The alt texts alt-redundant names when they are all the alt says. */
export const ALT_ONLY = ['image', 'picture', 'screenshot'];

const phrase = (p) => p.trim().toLowerCase().replace(/\s+/g, ' ');
const listOf = (v) => (Array.isArray(v) ? v.filter((p) => typeof p === 'string' && p.trim() !== '').map(phrase) : []);

/** The options alt-redundant reads from lint's options or portable-doc.json's lint section. */
export const altRedundantOptions = (o) => ({ altRedundant: o?.altRedundant, altRedundantAdd: o?.altRedundantAdd, altRedundantRemove: o?.altRedundantRemove });

// What alt-redundant finds in `alt`: { phrase, rest } with rest the alt after it, '' when nothing is left; null when none.
function redundant(alt, { altRedundantAdd, altRedundantRemove }) {
  if (typeof alt !== 'string') return null;
  const removed = new Set(listOf(altRedundantRemove));
  const text = alt.trim();
  const lower = phrase(text);
  if (ALT_ONLY.some((p) => !removed.has(p) && lower === p)) return { phrase: text, rest: '' };
  const prefixes = [...new Set([...ALT_PREFIXES, ...listOf(altRedundantAdd)])].filter((p) => !removed.has(p)).sort((a, b) => b.length - a.length);
  for (const p of prefixes) {
    const words = p.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const found = new RegExp(`^${words}(?=$|[\\s:,.;-])`, 'iu').exec(text);
    if (found) return { phrase: found[0], rest: text.slice(found[0].length).replace(/^[\s:,.;-]+/u, '') };
  }
  return null;
}

const capitalised = (text) => text.replace(/^\P{L}*\p{L}/u, (m) => m.toUpperCase());

/** alt-redundant, when `o.altRedundant` is true: each image whose alt opens on a phrase screen readers already say. */
export function altRedundantProblems(byPath, o, show = String) {
  if (o?.altRedundant !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    const found = b?.type === 'image' ? redundant(b.alt, o) : null;
    if (!found) continue;
    out.push(found.rest === ''
      ? { rule: 'alt-redundant', path, message: `the alt text "${show(b.alt.trim())}" says only what screen readers already announce; say what the image shows in alt` }
      : { rule: 'alt-redundant', path, message: `the alt text opens on "${show(found.phrase)}", which screen readers already announce; write "${show(capitalised(found.rest))}"` });
  }
  return out;
}

/**
 * alt-redundant's fix, when `o.altRedundant` is true: takes the phrase off each such alt in `blocks`, in place, and
 * capitalises what is left. { fixes, left }: an alt that would be left empty is kept, in `left` with why.
 */
export function fixRedundantAlts(blocks, o) {
  const fixes = [];
  const left = [];
  if (o?.altRedundant !== true) return { fixes, left };
  eachBlock(blocks, (b, path) => {
    const found = b?.type === 'image' ? redundant(b.alt, o) : null;
    if (!found) return;
    if (found.rest === '') {
      left.push({ rule: 'alt-redundant', path, message: 'kept, as the alt would be left empty; say what the image shows' });
      return;
    }
    const after = capitalised(found.rest);
    fixes.push({ rule: 'alt-redundant', path, message: `${b.alt} -> ${after}` });
    b.alt = after;
  });
  return { fixes, left };
}
