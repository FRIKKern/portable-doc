// SPDX-License-Identifier: Apache-2.0
// lint's hidden-characters rule: zero-width characters, soft hyphens and bidi controls a paste from chat
// tools, PDFs and word processors leaves in a doc's words and ids, and a Latin word holding a Cyrillic or
// Greek lookalike letter, each named by code point and character. lint --fix takes the invisible ones out
// of text; lookalikes, ids and code are only told. No file or process access, so the playground bundles it.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock, markHref } from './block-walk.js';
import { isInvisible } from './lint-link-empty.js';
import { NOT_WORDS, spots } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const HIDDEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\u061c]/u;
// A joiner beside an emoji or a letter of another script than Latin is how that script or emoji is written.
const JOINS = /[\p{Extended_Pictographic}\u{1f3fb}-\u{1f3ff}\ufe0f]|(?!\p{Script=Latin})\p{L}/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const RTL_LANGS = new Set(['ar', 'he', 'iw', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ckb', 'syr']);
// Cyrillic and Greek letters that look like a Latin one, with that letter.
const LOOKALIKES = new Map(Object.entries({ '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u0455': 's', '\u04bb': 'h', '\u0501': 'd', '\u04cf': 'l', '\u051b': 'q', '\u051d': 'w', '\u0410': 'A', '\u0412': 'B', '\u0415': 'E', '\u041a': 'K', '\u041c': 'M', '\u041d': 'H', '\u041e': 'O', '\u0420': 'P', '\u0421': 'C', '\u0422': 'T', '\u0425': 'X', '\u0405': 'S', '\u0406': 'I', '\u0408': 'J', '\u0423': 'Y', '\u03bf': 'o', '\u03bd': 'v', '\u03b9': 'i', '\u0391': 'A', '\u0392': 'B', '\u0395': 'E', '\u0396': 'Z', '\u0397': 'H', '\u0399': 'I', '\u039a': 'K', '\u039c': 'M', '\u039d': 'N', '\u039f': 'O', '\u03a1': 'P', '\u03a4': 'T', '\u03a5': 'Y', '\u03a7': 'X' }));

const code = (c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
// The word around character `at` of `s`, for the message: a long paragraph is not repeated whole. wordsOf(s) reads
// `s` once and answers each `at`, so a string of many hidden characters is not spread and walked again per one.
const wordsOf = (s) => {
  const chars = [...s];
  const space = chars.map((c) => /\s/u.test(c));
  // before[i]: the index after the last space before i, else 0; after[i]: the index of the first space past i, else the length.
  const before = new Array(chars.length);
  const after = new Array(chars.length);
  for (let i = 0, last = 0; i < chars.length; i++) {
    before[i] = last;
    if (space[i]) last = i + 1;
  }
  for (let i = chars.length - 1, next = chars.length; i >= 0; i--) {
    after[i] = next;
    if (space[i]) next = i;
  }
  // Hidden characters of one word come one after another and share its bounds, so the word last cut is kept for them:
  // a long word holding many is copied once, not once per character.
  let from = -1;
  let to = -1;
  let word = '';
  return (at) => {
    if (before[at - 1] !== from || after[at - 1] !== to) {
      from = before[at - 1];
      to = after[at - 1];
      word = chars.slice(from, to).join('');
    }
    return word;
  };
};
const kind = (c) => (c === '\u00ad' ? 'a soft hyphen' : BIDI.test(c) ? 'a bidi control' : 'a zero-width character');
export const isRtl = (lang) => typeof lang === 'string' && RTL_LANGS.has(lang.toLowerCase().split(/[-_]/)[0]);

// Each hidden character of `s` to tell: { c, at } (at counted in characters from 1). A joiner that writes an
// emoji or another script is kept, and a bidi control in right-to-left words or a right-to-left doc; code
// (`bidiOnly`) names every bidi control, Hebrew in a comment or not, for they can make it run other than it reads.
function hidden(s, rtl, bidiOnly = false) {
  const chars = [...s];
  const keepBidi = !bidiOnly && (rtl || RTL.test(s));
  const out = [];
  chars.forEach((c, i) => {
    if (!HIDDEN.test(c)) return;
    if (BIDI.test(c) ? keepBidi : bidiOnly) return;
    if ((c === '\u200c' || c === '\u200d') && (JOINS.test(chars[i - 1] ?? '') || JOINS.test(chars[i + 1] ?? ''))) return;
    out.push({ c, at: i + 1 });
  });
  return out;
}

// Each Cyrillic or Greek lookalike in a word mostly of Latin letters: { c, at, word, script }.
function lookalikes(s) {
  const out = [];
  let offset = 0;
  for (const part of s.split(/([\p{L}\p{M}]+)/u)) {
    const chars = [...part];
    const latin = chars.filter((c) => /\p{Script=Latin}/u.test(c)).length;
    const other = chars.filter((c) => /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(c)).length;
    if (latin && other && latin >= other) chars.forEach((c, i) => LOOKALIKES.has(c) && out.push({ c, at: offset + i + 1, word: part, script: /\p{Script=Cyrillic}/u.test(c) ? 'Cyrillic' : 'Greek' }));
    offset += chars.length;
  }
  return out;
}

// A link's words that are only invisible characters are link-empty's.
const linkEmpties = (v) => (v.type === 'link' && Array.isArray(v.children) && isInvisible(v.children.map((x) => (isMap(x) && typeof x.value === 'string' ? x.value : '')).join(''))) || (markHref(v) !== null && typeof v.value === 'string' && isInvisible(v.value));

// Each string to read under `blocks`: { path, s, where, fixable, bidiOnly, holder, key }.
function places(blocks) {
  const out = spots(blocks, linkEmpties).map(({ path, holder, key }) => ({ path, s: holder[key], where: 'the text', fixable: true, holder, key }));
  eachBlock(blocks, (b, path) => {
    if (typeof b.id === 'string') out.push({ path, s: b.id, where: 'the id', fixable: false });
    if (!NOT_WORDS.includes(b.type)) return;
    const walk = (v, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (typeof v === 'string') out.push({ path, s: v, where: `the ${b.type} block`, fixable: false, bidiOnly: true });
      else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
      else if (isMap(v)) for (const [k, x] of Object.entries(v)) if (k !== 'type' && k !== 'id') walk(x, depth + 1);
    };
    walk(b, 0);
  });
  return out;
}

/** hidden-characters' problems under `blocks`, in document order by kind: { rule, path, message }. */
export function hiddenCharProblems(blocks, lang, show = String) {
  const out = [];
  const rtl = isRtl(lang);
  for (const p of places(blocks)) {
    const found = hidden(p.s, rtl, p.bidiOnly);
    const wordAt = found.length && !p.bidiOnly ? wordsOf(p.s) : null;
    for (const { c, at } of found) {
      const why = BIDI.test(c) ? 'it can make the text show other than it reads' : 'it splits the word for search and copy';
      const fix = p.fixable ? 'take it out (lint --fix does)' : p.bidiOnly ? 'take it out unless the code needs it' : 'rename it and the links to it';
      out.push({ rule: 'hidden-characters', path: p.path, message: `${kind(c)} (${code(c)}) at character ${at} of ${p.bidiOnly ? p.where : `${p.where}, in "${show(wordAt(at))}"`}; ${why}, so ${fix}` });
    }
    if (!p.bidiOnly)
      for (const { c, at, word, script } of lookalikes(p.s)) out.push({ rule: 'hidden-characters', path: p.path, message: `the ${script} ${c} (${code(c)}) at character ${at} of ${p.where} looks like Latin ${LOOKALIKES.get(c)} in the word "${show(word)}", so search misses it; retype the letter` });
  }
  return out;
}

/** hidden-characters' fix, in place: the hidden characters lint names in text taken out. Lookalikes, ids and code are left. With no `lang` key in `prose`, bidi controls stay. */
export function fixHiddenChars(blocks, prose = {}) {
  const fixes = [];
  const rtl = !Object.hasOwn(prose, 'lang') || isRtl(prose.lang);
  for (const p of places(blocks)) {
    if (!p.fixable) continue;
    const found = hidden(p.s, rtl);
    if (!found.length) continue;
    const gone = new Set(found.map((f) => f.at));
    p.holder[p.key] = [...p.s].filter((_, i) => !gone.has(i + 1)).join('');
    fixes.push({ rule: 'hidden-characters', path: p.path, message: `${[...new Set(found.map((f) => code(f.c)))].join(', ')} -> removed` });
  }
  return fixes;
}
