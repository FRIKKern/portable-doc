// SPDX-License-Identifier: Apache-2.0
// alt-redundant: alt text that starts "Image of", "Screenshot of" and the like, which screen readers
// hear twice, as they say "image" before the alt. Off until lint.altRedundant is true (the strict profile
// sets it); lint.altRedundantAdd and lint.altRedundantRemove change the English phrases. No file or
// process access, as lint-core.js has none.

import { eachBlock } from './block-walk.js';

/** The phrases alt-redundant takes off the start of alt text, folded to lower case, unless told otherwise. */
export const ALT_PHRASES = ['image of', 'picture of', 'photo of', 'photograph of', 'screenshot of', 'graphic of', 'icon of', 'an image of', 'a picture of', 'a screenshot of'];
/** The words alt text may not be on its own: they say only that the image is one. */
export const ALT_WORDS = ['image', 'picture', 'screenshot'];
/** The rule's portable-doc.json lint keys, which every caller of lint and fixDoc passes on as they are. */
export const ALT_KEYS = ['altRedundant', 'altRedundantAdd', 'altRedundantRemove'];

/** The rule's keys set in `o` (portable-doc.json's lint section, or lint's options), unset ones left out. */
export const altOptions = (o) => Object.fromEntries(ALT_KEYS.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

const fold = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The prefixes and lone words in force, or null when the rule is off: the defaults with `remove` taken out and `add` put in.
function phrasesOf({ altRedundant, altRedundantAdd = [], altRedundantRemove = [] } = {}) {
  if (altRedundant !== true) return null;
  const gone = new Set(altRedundantRemove.map(fold));
  const phrases = [...new Set([...ALT_PHRASES, ...altRedundantAdd.map(fold)])].filter((p) => p !== '' && !gone.has(p));
  // Longest first, so "an image of" is taken whole where "image of" would also do.
  phrases.sort((a, b) => b.length - a.length);
  const starts = phrases.map((p) => new RegExp(`^${p.split(' ').map(escaped).join('\\s+')}(?:\\s+|$)`, 'iu'));
  return { starts, words: new Set(ALT_WORDS.filter((w) => !gone.has(w))) };
}

// `alt` with each redundant phrase taken off its start and its first letter capitalised: { after, cut }, cut false when none
// starts it; after '' when nothing but the phrases (or a lone word) is left.
function stripped(alt, { starts, words }) {
  let rest = alt.trim();
  let cut = false;
  for (let again = true; again; ) {
    again = false;
    if (words.has(fold(rest).replace(/[.!:]+$/, ''))) return { after: '', cut: true };
    for (const start of starts) {
      const m = start.exec(rest);
      if (!m) continue;
      rest = rest.slice(m[0].length);
      [cut, again] = [true, rest !== ''];
      break;
    }
  }
  return { after: rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), cut };
}

// Each image under `byPath` (path to block) with string alt text, as [path, block].
const images = (byPath) => [...byPath].filter(([, b]) => b.type === 'image' && typeof b.alt === 'string' && b.alt.trim() !== '');

const onlyImage = (alt, show) => `the alt text "${show(alt.trim())}" says only that it is an image, which screen readers already say; say what it shows in alt`;

/**
 * alt-redundant: each image under `byPath` whose alt text starts with a phrase of `options` (lint.altRedundant,
 * lint.altRedundantAdd, lint.altRedundantRemove), or is only "image", "picture" or "screenshot". Captions are visible
 * text and not read. None unless options.altRedundant is true.
 */
export function altRedundantProblems(byPath, options, show = String) {
  const phrases = phrasesOf(options);
  if (!phrases) return [];
  const out = [];
  for (const [path, b] of images(byPath)) {
    const { after, cut } = stripped(b.alt, phrases);
    if (!cut) continue;
    const message = after === '' ? onlyImage(b.alt, show) : `the alt text "${show(b.alt.trim())}" starts with words screen readers already say, as they say "image" first; start with what it shows: "${show(after)}"`;
    out.push({ rule: 'alt-redundant', path, message });
  }
  return out;
}

/**
 * alt-redundant's fix on `blocks` in place, as altRedundantProblems finds them: the phrase taken off and the first letter
 * left capitalised. { fixes, left }: an alt that would be left empty stays as it is, in `left` with why.
 */
export function fixAltRedundant(blocks, options) {
  const phrases = phrasesOf(options);
  const fixes = [];
  const left = [];
  if (!phrases) return { fixes, left };
  const byPath = new Map();
  eachBlock(blocks, (b, path) => void byPath.set(path, b));
  for (const [path, b] of images(byPath)) {
    const { after, cut } = stripped(b.alt, phrases);
    if (!cut) continue;
    if (after === '') {
      left.push({ rule: 'alt-redundant', path, message: onlyImage(b.alt, String) });
      continue;
    }
    fixes.push({ rule: 'alt-redundant', path, message: `${b.alt.trim()} -> ${after}` });
    b.alt = after;
  }
  return { fixes, left };
}
