// SPDX-License-Identifier: Apache-2.0
// lint's spelling rule: each word a reader sees, outside code, maths and addresses, held against the
// team's dictionaries (portable-doc.json lint.dictionaries) and own words (lint.words), with the closest
// dictionary words as suggestions. No file or process access, as lint-core.js has none.

import { spots } from './lint-terms.js';

/** A word's key, as `portable-doc words` folds it (commands/words.js, which reads files, so not imported here). */
const fold = (w) => w.normalize('NFC').replace(/’/g, "'").toUpperCase().toLowerCase();

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
// Addresses typed as words (https://…, www.…, a@b.c) are not words to spell.
const ADDRESS = /(?:[a-z][a-z\d+.-]*:\/\/|www\.)\S*|\S+@\S+/giu;
/** The most distinct unknown words a doc gets suggestions for; the rest are named without. */
export const MAX_SUGGESTED = 200;

/**
 * The folded words of a dictionary file's `text`: a plain list, one word per line (# comment lines
 * skipped), or a Hunspell .dic (its count line skipped, each word's stem up to its /flags, with no
 * affix expansion, so the team gives every form).
 */
export function dictionaryWords(text) {
  const out = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const word = raw.trim().split(/[/\t]/)[0].trim();
    if (word !== '' && !word.startsWith('#') && !/^\d+$/.test(word)) out.push(fold(word));
  }
  return out;
}

/** One Set of every folded word in `lists` (each a list of words) and `words`, the team's own. */
export function spellingSet(lists, words = []) {
  const out = new Set();
  for (const list of lists) for (const w of list) out.add(fold(w));
  for (const w of words) out.add(fold(w));
  return out;
}

// Each Set's words by length, built the first time a suggestion is asked of it.
const byLength = new WeakMap();
function lengths(dictionary) {
  let out = byLength.get(dictionary);
  if (!out) {
    out = new Map();
    for (const w of dictionary) out.get(w.length)?.push(w) ?? out.set(w.length, [w]);
    byLength.set(dictionary, out);
  }
  return out;
}

/** The edits (insert, delete, change, swap two side by side) between `a` and `b`, 3 for any more than 2. */
export function editsApart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let before = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      row.push(v);
      least = Math.min(least, v);
    }
    if (least > 2) return 3;
    [before, prev] = [prev, row];
  }
  return Math.min(prev[b.length], 3);
}

/** Up to three dictionary words within two edits of folded `word`: fewest edits first, then the same first letter, then A to Z. */
export function suggestions(word, dictionary) {
  const near = [];
  const all = lengths(dictionary);
  for (let n = word.length - 2; n <= word.length + 2; n++) {
    for (const w of all.get(n) ?? []) {
      const d = editsApart(word, w);
      if (d <= 2) near.push({ w, d });
    }
  }
  const rank = (x) => x.d * 2 + (x.w[0] === word[0] ? 0 : 1);
  return near.sort((x, y) => rank(x) - rank(y) || (x.w < y.w ? -1 : 1)).slice(0, 3).map((x) => x.w);
}

// Is the word known: whole, without a possessive 's, or each part of a hyphenated word.
function known(key, dictionary) {
  if (dictionary.has(key) || dictionary.has(key.replace(/'s$/u, ''))) return true;
  return key.includes('-') && key.split('-').every((part) => dictionary.has(part));
}

/**
 * Each word under `blocks` in no word of `dictionary` (a Set of folded words), outside code, maths and
 * addresses: a Map from its folded key to { word, path, count }, the form and block path where first seen
 * and how often it is used. Words with a digit, single letters and words in capitals (API) are left
 * alone. `portable-doc words --unknown` lists these, so its list is this rule's.
 */
export function unknownWords(blocks, dictionary) {
  const unknown = new Map();
  for (const { path, holder, key } of spots(blocks)) {
    for (const [w] of holder[key].replace(ADDRESS, ' ').matchAll(WORD)) {
      if (/\p{N}/u.test(w) || [...w].length < 2 || w === w.toUpperCase()) continue;
      const k = fold(w);
      const had = unknown.get(k);
      if (had) had.count++;
      else if (!known(k, dictionary)) unknown.set(k, { word: w, path, count: 1 });
    }
  }
  return unknown;
}

/** The first dictionary word one edit from folded `word` (A to Z), or undefined. */
export function oneEditAway(word, dictionary) {
  const all = lengths(dictionary);
  let best;
  for (let n = word.length - 1; n <= word.length + 1; n++) {
    for (const w of all.get(n) ?? []) if ((best === undefined || w < best) && editsApart(word, w) <= 1) best = w;
  }
  return best;
}

/**
 * Each word under `blocks` in no word of `dictionary` (a Set of folded words; none: nothing), as
 * unknownWords finds them: { rule: 'spelling', path, message }, once per word at its first place,
 * with its count and up to three suggestions.
 */
export function spellingProblems(blocks, dictionary, show = String) {
  if (!(dictionary instanceof Set) || dictionary.size === 0) return [];
  const unknown = unknownWords(blocks, dictionary);
  const out = [];
  let asked = 0;
  for (const [k, { word, path, count }] of unknown) {
    const near = asked++ < MAX_SUGGESTED ? suggestions(k, dictionary) : [];
    const uses = count === 1 ? 'used once' : `used ${count} times`;
    const fix = near.length ? `did you mean ${near.map((s) => `"${show(s)}"`).join(', ')}?` : 'fix the spelling or add the word to lint.words';
    out.push({ rule: 'spelling', path, message: `"${show(word)}" is in no dictionary, ${uses}; ${fix}` });
  }
  return out;
}
