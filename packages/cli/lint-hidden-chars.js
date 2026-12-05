// SPDX-License-Identifier: Apache-2.0
// hidden-characters: characters a reader cannot see that a paste from chat tools, PDFs and word processors leaves:
// zero-width spaces and joiners, the word joiner and BOM inside words (they split a word for search), soft hyphens,
// bidi controls (they can make text show differently from what it holds) and Cyrillic or Greek lookalikes inside a
// Latin word. Each is named by code point and place. lint --fix removes the zero-width characters, soft hyphens and
// bidi controls, but a bidi character beside right-to-left text in a doc whose meta.lang is right-to-left; lookalikes
// and ids are told only. Code is checked for bidi controls only, and told. No file or process access.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { NOT_WORDS, isCode } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const NAMES = {
  0x00ad: 'soft hyphen', 0x061c: 'Arabic letter mark', 0x200b: 'zero-width space', 0x200c: 'zero-width non-joiner', 0x200d: 'zero-width joiner',
  0x200e: 'left-to-right mark', 0x200f: 'right-to-left mark', 0x202a: 'left-to-right embedding', 0x202b: 'right-to-left embedding',
  0x202c: 'pop directional formatting', 0x202d: 'left-to-right override', 0x202e: 'right-to-left override', 0x2060: 'word joiner',
  0x2066: 'left-to-right isolate', 0x2067: 'right-to-left isolate', 0x2068: 'first strong isolate', 0x2069: 'pop directional isolate', 0xfeff: 'zero-width no-break space',
};
const HIDDEN = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;
const HIDDEN_ONE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;
const BIDI_CONTROL = /[\u202a-\u202e\u2066-\u2069]/u;
const BIDI_MARK = /[\u061c\u200e\u200f]/u;
const VISIBLE = /[^\s\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;
const RTL_TEXT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;
const RTL_LANGS = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ps', 'sd', 'syr', 'ug', 'ur', 'yi']);
// Cyrillic and Greek letters that look like a Latin one, each followed by that Latin letter.
const LOOKALIKES = new Map(['\u0430a', '\u0435e', '\u043eo', '\u0440p', '\u0441c', '\u0443y', '\u0445x', '\u0456i', '\u0458j', '\u0455s', '\u0501d', '\u04bbh', '\u051bq', '\u051dw', '\u04cfl',
  '\u0410A', '\u0412B', '\u0415E', '\u041aK', '\u041cM', '\u041dH', '\u041eO', '\u0420P', '\u0421C', '\u0422T', '\u0423Y', '\u0425X', '\u0406I', '\u0408J', '\u0405S',
  '\u03bfo', '\u03b1a', '\u03bdv', '\u03b9i', '\u03bak', '\u03c1p', '\u03c5u', '\u0391A', '\u0392B', '\u0395E', '\u0396Z', '\u0397H', '\u0399I', '\u039aK', '\u039cM', '\u039dN', '\u039fO', '\u03a1P', '\u03a4T', '\u03a5Y', '\u03a7X'].map((p) => [p[0], p[1]]));
const WORD = /[\p{L}\p{M}]+/gu;
const LATIN = /\p{Script=Latin}/u;
const OTHER = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
// The fields a reader sees as words, as lint-terms.js reads them; a text node's value too.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];

/** Is `lang` (meta.lang) a right-to-left language: Arabic, Hebrew, Persian, Urdu and the like, or a tag with a right-to-left script. */
export const isRtlLang = (lang) => typeof lang === 'string' && (RTL_LANGS.has(lang.toLowerCase().split(/[-_]/)[0]) || /[-_](?:arab|hebr|syrc|thaa|nkoo|adlm)(?:[-_]|$)/i.test(lang));

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
const visibleOf = (s) => s.replace(HIDDEN, '');
// The nearest character before or after `i` that is not hidden: a joiner between two of those is doing its job.
function neighbour(s, i, step) {
  for (let k = i + step; k >= 0 && k < s.length; k += step) if (!HIDDEN_ONE.test(s[k])) return s.codePointAt(step < 0 && /[\udc00-\udfff]/.test(s[k]) && k > 0 ? k - 1 : k);
  return undefined;
}
// The word around `i`, at most 40 units each way, hidden characters taken out, for the message.
const wordAt = (s, i) => visibleOf(s.slice(Math.max(0, i - 40), i).split(/\s/u).at(-1) + s.slice(i, i + 40).split(/\s/u)[0]);

// Each hidden character and lookalike in string `s`: { index, cp, kind, fix }. `code` reads bidi controls only;
// `rtl` is a right-to-left doc, where bidi characters beside right-to-left text are the text's own.
function findIn(s, { code = false, rtl = false } = {}) {
  const out = [];
  const rtlHere = rtl && RTL_TEXT.test(s);
  const visible = VISIBLE.test(s);
  for (const { 0: c, index } of s.matchAll(HIDDEN)) {
    const cp = c.codePointAt(0);
    if (BIDI_CONTROL.test(c)) out.push({ index, cp, kind: 'bidi', fix: !code && !rtlHere });
    else if (code) continue;
    else if (BIDI_MARK.test(c)) {
      if (!rtlHere) out.push({ index, cp, kind: 'mark', fix: true });
    } else if (visible) {
      // A joiner next to an emoji, an Indic or an Arabic letter is part of how the text is written.
      if ((cp === 0x200c || cp === 0x200d) && [neighbour(s, index, -1), neighbour(s, index, 1)].some((n) => n !== undefined && n > 0x24f)) continue;
      out.push({ index, cp, kind: cp === 0x00ad ? 'soft' : 'zero', fix: true });
    }
  }
  if (!code) {
    for (const { 0: word, index } of s.matchAll(WORD)) {
      if (!LATIN.test(word) || !OTHER.test(word)) continue;
      const letters = [...word];
      if (letters.filter((x) => LATIN.test(x)).length < letters.filter((x) => OTHER.test(x)).length) continue;
      let at = index;
      for (const x of letters) {
        if (LOOKALIKES.has(x)) out.push({ index: at, cp: x.codePointAt(0), kind: 'lookalike', fix: false, word, latin: LOOKALIKES.get(x) });
        at += x.length;
      }
    }
  }
  out.sort((a, b) => a.index - b.index);
  // Each one's place, character (code point) and line and column, counted in one pass, as a string may be long.
  let k = 0;
  let chars = 0;
  let line = 1;
  let col = 0;
  for (const f of out) {
    for (; k < f.index; k++) {
      // The low half of a surrogate pair is not a character of its own.
      const low = (s.charCodeAt(k) & 0xfc00) === 0xdc00 && k > 0 && (s.charCodeAt(k - 1) & 0xfc00) === 0xd800;
      if (s[k] === '\n') {
        line++;
        col = -1;
      }
      if (!low) {
        chars++;
        col++;
      }
    }
    Object.assign(f, { at: chars + 1, line, col: col + 1 });
  }
  return out;
}

// Each string to read under `blocks`: { path, holder, key, kind: 'text' | 'code' | 'id' }, in document order.
function strings(blocks) {
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  const out = [];
  let left = null;
  eachBlock(blocks, (block, path) => {
    // eachBlock visits a block's nested blocks right after it, so only the last code block can hold this one.
    if (left === null || !path.startsWith(`${left}/`)) left = NOT_WORDS.includes(block.type) ? path : null;
    if (typeof block.id === 'string') out.push({ path, holder: block, key: 'id', kind: 'id' });
    const walk = (v, depth, code) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) return v.forEach((x) => !nested.has(x) && walk(x, depth + 1, code));
      if (!isMap(v)) return;
      const inCode = code || isCode(v);
      const keys = inCode ? Object.keys(v).filter((k) => k !== 'type' && k !== 'id') : v.type === 'text' ? ['value', ...FIELDS] : FIELDS;
      for (const key of keys) if (typeof v[key] === 'string') out.push({ path, holder: v, key, kind: inCode ? 'code' : 'text' });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !nested.has(x)) walk(x, depth + 1, inCode);
    };
    walk(block, 0, left !== null);
  });
  return out;
}

function message(s, f, kind, show) {
  const name = `${hex(f.cp)} (${f.kind === 'lookalike' ? `${/\p{Script=Greek}/u.test(String.fromCodePoint(f.cp)) ? 'Greek' : 'Cyrillic'} ${show(String.fromCodePoint(f.cp))}, which looks like ${f.latin}` : NAMES[f.cp]})`;
  if (kind === 'code') return `the code has ${name} at line ${f.line}, column ${f.col}, which can make the code read differently from what runs; remove it unless the code means it`;
  const at = `at character ${f.at}`;
  if (f.kind === 'lookalike') return `the word "${show(f.word)}" mixes Latin letters with ${name} ${at}, so search for it fails; type the Latin ${f.latin}`;
  const where = kind === 'id' ? `the id "${show(visibleOf(s.slice(0, 80)))}"` : `"${show(wordAt(s, f.index))}"`;
  const why = f.kind === 'bidi' ? 'can make the text show differently from what it holds' : f.kind === 'mark' ? 'is in a doc whose meta.lang is not right-to-left, or beside no right-to-left text' : f.kind === 'soft' ? 'splits the word for search' : 'splits the word for search and copy';
  const what = kind === 'id' ? '; remove it from the id and from the links to it' : f.fix ? '; remove it' : '; it sits beside right-to-left text in a right-to-left doc, so check it by hand';
  return `${name} ${at} of ${where} ${why}${what}`;
}

/** hidden-characters' problems under `blocks`, in document order: { rule, path, message }. `meta` is the doc's (meta.lang). */
export function hiddenCharProblems(blocks, meta, show = String) {
  const rtl = isRtlLang(isMap(meta) ? meta.lang : undefined);
  const out = [];
  for (const { path, holder, key, kind } of strings(blocks)) {
    const s = holder[key];
    for (const f of findIn(s, { code: kind === 'code', rtl })) out.push({ rule: 'hidden-characters', path, message: message(s, f, kind, show) });
  }
  return out;
}

/**
 * hidden-characters' fix, in place: each zero-width character, soft hyphen and bidi character it names in a reader's
 * words is removed; one in code or an id, a lookalike, and a bidi character beside right-to-left text in a doc whose
 * `lang` is right-to-left are left. Returns the fixes, { rule, path, message }, in document order.
 */
export function fixHiddenChars(blocks, lang) {
  const rtl = isRtlLang(lang);
  const fixes = [];
  for (const { path, holder, key, kind } of strings(blocks)) {
    if (kind !== 'text') continue;
    const s = holder[key];
    const gone = findIn(s, { rtl }).filter((f) => f.fix);
    if (!gone.length) continue;
    const cut = new Set(gone.map((f) => f.index));
    // Every hidden character is one UTF-16 unit, so its index is its place.
    holder[key] = s.split('').filter((_, i) => !cut.has(i)).join('');
    for (const f of gone) fixes.push({ rule: 'hidden-characters', path, message: `${hex(f.cp)} in "${wordAt(s, f.index)}" -> removed` });
  }
  return fixes;
}
