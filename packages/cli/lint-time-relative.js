// SPDX-License-Identifier: Apache-2.0
// lint's time-relative rule (portable-doc.json lint.timeRelative): words that go stale as time passes ("currently",
// "recently", "new", "soon", "next month"), so a doc says a date or a version instead. Off until lint.timeRelative is
// true; lint.timeRelativeAdd and lint.timeRelativeRemove change the English list, and a doc whose meta.lang is not
// English gets only the add list. Code, maths, headings, quotes and link words are left alone, and so is a sentence
// holding an ISO date or a version number, as it is anchored already. Not fixed by lint --fix: the date is the
// writer's to give. No file or process access, as lint-core.js has none.

import { isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The English words and phrases time-relative names. */
export const TIME_RELATIVE = ['currently', 'recently', 'new', 'newly', 'soon', 'upcoming', 'latest', 'at the moment', 'these days', 'next week', 'next month', 'next year', 'this year', 'last year', 'today', 'nowadays'];

// An ISO date (2026-12-04, 2026-12) or a version number (v2, 2.3, 2.3.1, version 4): the sentence is anchored.
const ANCHOR = /\b\d{4}-\d{2}(?:-\d{2})?\b|\bv\d+\b|\b\d+\.\d+(?:\.\d+)*\b|\bversion\s+\d/i;
// A sentence: up to . ! or ? before a space or the end, so "2.3" stays whole; a line break between fields ends one too.
const SENTENCE = /(?:[^.!?\n]|[.!?](?=\S))+[.!?]*/g;
// A quote's opening mark and the mark that closes it: "...", “...”, ‘...’ and «...».
const OPENER = /["\u201c\u2018\u00ab]/g;
const CLOSER = new Map([['"', '"'], ['\u201c', '\u201d'], ['\u2018', '\u2019'], ['\u00ab', '\u00bb']]);
const WORDLIKE = /[\p{L}\p{N}]/u;
// Between two text runs: no word and no sentence end, so a word split by a mark is not read as two.
const JOIN = String.fromCharCode(0);
const QUOTE_BLOCKS = new Set(['quote', 'blockquote', 'pullquote']);
const isLink = (n) => n.type === 'link' || (Array.isArray(n.marks) && n.marks.some((m) => m === 'link' || m?.type === 'link'));
const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');
const phrase = (p) => p.trim().toLowerCase().replace(/\s+/g, ' ');
const listOf = (v) => (Array.isArray(v) ? v.filter((p) => typeof p === 'string' && p.trim() !== '').map(phrase) : []);

// The [from, to) stretches of `sentence` in quotes, in order: from each opening mark to the first mark after it that
// closes it, and on from there; an opening mark no mark closes is passed over. Each closing mark is looked for once
// past the last one found, so a long run of opening marks with no closer is read in one walk.
function quotedSpans(sentence) {
  const spans = [];
  const next = new Map();
  const open = new RegExp(OPENER);
  for (let m; (m = open.exec(sentence)); ) {
    const close = CLOSER.get(m[0]);
    let at = next.get(close);
    if (at === undefined || (at !== -1 && at <= m.index)) next.set(close, (at = sentence.indexOf(close, m.index + 1)));
    if (at === -1) continue;
    spans.push([m.index, at + 1]);
    open.lastIndex = at + 1;
  }
  return spans;
}

// A letter, digit, _ or -: a phrase is named only with none next to it. A run of white space but line ends: what one
// space of a phrase takes. Both case aside, as the phrases are.
const WORD_CHAR = /^[\p{L}\p{N}_-]$/iu;
const SPACE_CHAR = /^[^\S\n]$/iu;
const SPACE = -2;
const OTHER = -1;

// For each character, the first of `chars` (sorted, distinct) that is the same case aside, or OTHER: found by halving,
// each half a character class the regex engine reads case aside, so a character is the same exactly when a regex says so.
function sameCase(chars) {
  const classes = new Map();
  const has = (lo, hi, c) => {
    const key = lo * (chars.length + 1) + hi;
    let re = classes.get(key);
    if (!re) classes.set(key, (re = new RegExp(`^[${chars.slice(lo, hi).map((ch) => `\\u{${ch.codePointAt(0).toString(16)}}`).join('')}]$`, 'iu')));
    return re.test(c);
  };
  const known = new Map();
  return (c) => {
    let at = known.get(c);
    if (at !== undefined) return at;
    at = OTHER;
    if (chars.length && has(0, chars.length, c)) {
      let lo = 0;
      let hi = chars.length;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (has(lo, mid, c)) hi = mid;
        else lo = mid;
      }
      at = lo;
    }
    known.set(c, at);
    return at;
  };
}

// Each code point of `s` as a string, a lone surrogate as one, as a u regex reads them.
function* codePoints(s) {
  for (let i = 0; i < s.length; ) {
    const n = s.codePointAt(i) > 0xffff ? 2 : 1;
    yield [i, s.slice(i, i + n)];
    i += n;
  }
}

/**
 * The phrases to name for `lang`, longest first, as a function from a sentence to its hits ({ 0: words, index }, in
 * order): what one global RegExp of the phrases, each space a run of white space but line ends and no letter, digit,
 * _ or - on either side, case aside, matches. At each place the first phrase in that order that fits is taken, and the
 * next is looked for after it. Read in one walk however long the phrases: each character as the phrase character it is
 * the same as case aside, each run of spaces as one, and the phrases as an Aho-Corasick automaton over them
 * reversed, so that walking the sentence from its end gives, at each place, every phrase that starts there. null when
 * there are none.
 */
function patternOf({ add, remove, lang }) {
  const removed = new Set(listOf(remove));
  const base = langOf(lang) === '' || langOf(lang) === 'en' ? TIME_RELATIVE : [];
  const words = [...new Set([...base, ...listOf(add)])].filter((p) => !removed.has(p)).sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  const chars = [...new Set(words.flatMap((w) => [...codePoints(w)].map(([, c]) => c)).filter((c) => c !== ' '))].sort();
  const same = sameCase(chars);
  const symbols = words.map((w) => [...codePoints(w)].map(([, c]) => (c === ' ' ? SPACE : same(c))));
  const isWord = (sym) => sym >= 0 && WORD_CHAR.test(chars[sym]);

  // The trie of the phrases reversed: each node's children, depth, one phrase through it, and the first phrase (in
  // order) ending there.
  const children = [new Map()];
  const depth = [0];
  const through = [0];
  const ends = [Infinity];
  symbols.forEach((seq, j) => {
    let v = 0;
    for (let i = seq.length - 1; i >= 0; i--) {
      let next = children[v].get(seq[i]);
      if (next === undefined) {
        next = children.length;
        children.push(new Map());
        depth.push(depth[v] + 1);
        through.push(j);
        ends.push(Infinity);
        children[v].set(seq[i], next);
      }
      v = next;
    }
    if (ends[v] === Infinity) ends[v] = j;
  });
  // Each node's fall-back (the longest proper suffix of its reversed words that is a node: in reading order, the
  // longest phrase start that is a start of its own), and `best`: the first phrase among those shorter than the node
  // that start where it starts and whose next character, which the node holds, is no letter, digit, _ or -.
  const fail = new Array(children.length).fill(0);
  const best = new Array(children.length).fill(Infinity);
  const queue = [0];
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q];
    for (const [sym, v] of children[u]) {
      let f = fail[u];
      while (u !== 0 && f !== 0 && !children[f].has(sym)) f = fail[f];
      fail[v] = u === 0 ? 0 : (children[f].get(sym) ?? 0);
      const g = fail[v];
      const after = symbols[through[v]][symbols[through[v]].length - 1 - (depth[v] - 1 - depth[g])];
      best[v] = Math.min(best[g], ends[g] !== Infinity && !isWord(after) ? ends[g] : Infinity);
      queue.push(v);
    }
  }

  // Each code point's symbol (SPACE for a space) and whether it is a letter, digit, _ or -.
  const info = new Map();
  const infoOf = (c) => {
    let i = info.get(c);
    if (!i) info.set(c, (i = { sym: SPACE_CHAR.test(c) ? SPACE : same(c), word: WORD_CHAR.test(c) }));
    return i;
  };
  return (sentence) => {
    // The sentence as symbols: each run of spaces one, every other code point its phrase character or OTHER.
    const sym = [];
    const from = [];
    const word = [];
    for (let i = 0; i < sentence.length; ) {
      const size = sentence.codePointAt(i) > 0xffff ? 2 : 1;
      const { sym: s, word: w } = infoOf(size === 1 ? sentence[i] : sentence.slice(i, i + 2));
      if (s !== SPACE || sym[sym.length - 1] !== SPACE) {
        sym.push(s);
        from.push(i);
        word.push(w);
      }
      i += size;
    }
    const n = sym.length;
    // From the end: at each place the first phrase that starts there with no letter, digit, _ or - before or after it.
    const first = new Array(n).fill(Infinity);
    for (let s = n - 1, v = 0; s >= 0; s--) {
      while (v !== 0 && !children[v].has(sym[s])) v = fail[v];
      v = children[v].get(sym[s]) ?? 0;
      if (s > 0 && word[s - 1]) continue;
      const e = s + depth[v];
      first[s] = Math.min(best[v], ends[v] !== Infinity && (e === n || !word[e]) ? ends[v] : Infinity);
    }
    const hits = [];
    for (let s = 0; s < n; s++) {
      if (first[s] === Infinity) continue;
      const e = s + symbols[first[s]].length;
      const index = from[s];
      hits.push({ 0: sentence.slice(index, e === n ? sentence.length : from[e]), index });
      s = e - 1;
    }
    return hits;
  };
}

// Each block's words outside code, headings and quotes, as one text per block path: { text, links }, links the
// [from, to) stretches that are a link's words (read for anchors, never named).
function textsOf(blocks) {
  const leave = (v) => isHeading(v) || QUOTE_BLOCKS.has(v.type);
  const outside = new Set(spots(blocks, (v) => leave(v) || isLink(v)).map((s) => s.holder));
  const byPath = new Map();
  for (const { path, holder, key } of spots(blocks, leave)) {
    const t = byPath.get(path) ?? { text: '', links: [] };
    if (t.text !== '') t.text += key === 'value' ? JOIN : '\n';
    if (!outside.has(holder)) t.links.push([t.text.length, t.text.length + holder[key].length]);
    t.text += holder[key];
    byPath.set(path, t);
  }
  return byPath;
}

/**
 * time-relative's problems under `blocks`, one per stale word; `options` { on, add, remove, lang }: lint.timeRelative
 * (off unless true), lint.timeRelativeAdd and lint.timeRelativeRemove, and the doc's meta.lang (not English: the add list only).
 */
export function timeRelativeProblems(blocks, options = {}, show = String) {
  if (options.on !== true) return [];
  const pattern = patternOf(options);
  if (!pattern) return [];
  const out = [];
  for (const [path, { text, links }] of textsOf(blocks)) {
    // Hits come in order and links and quotes are in order, none overlapping the next, so each is passed once: `link`
    // and `q` are the first link and quote that end after the hit.
    let link = 0;
    for (const { 0: sentence, index: start } of text.matchAll(SENTENCE)) {
      if (ANCHOR.test(sentence)) continue;
      const quoted = quotedSpans(sentence);
      let q = 0;
      let firstWord;
      for (const { 0: hit, index } of pattern(sentence)) {
        const at = start + index;
        while (q < quoted.length && quoted[q][1] <= index) q++;
        if (q < quoted.length && quoted[q][0] <= index) continue;
        while (link < links.length && links[link][1] <= at) link++;
        if (link < links.length && links[link][0] < at + hit.length) continue;
        // A capital mid-sentence is a name ("New York", "the Latest News page"), not a claim about time.
        if (/^\p{Lu}/u.test(hit) && (firstWord ??= sentence.search(WORDLIKE)) !== -1 && firstWord < index) continue;
        const words = hit.replace(/\s+/g, ' ');
        out.push({ rule: 'time-relative', path, message: `"${show(words)}" goes stale as time passes; say the date or version instead, such as "as of December 2026" or "since version 2.3"` });
      }
    }
  }
  return out;
}
