// SPDX-License-Identifier: Apache-2.0
// lint's hidden-characters rule: characters pasted from chat tools, PDFs and word processors that a
// reader cannot see (zero-width spaces, word joiners, byte order marks, soft hyphens), bidi controls
// that make text show other than it reads, a no-break space beside another space, and Cyrillic or
// Greek lookalikes inside a Latin word. lint --fix removes the invisible ones from prose; lookalikes,
// spaces, ids and code are named only. No file or process access, as lint-core.js has none.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { NOT_WORDS, isCode, spots } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const NAMES = new Map([
  [0x00ad, 'soft hyphen'], [0x200b, 'zero-width space'], [0x200c, 'zero-width non-joiner'], [0x200d, 'zero-width joiner'],
  [0x2060, 'word joiner'], [0xfeff, 'zero-width no-break space'], [0x061c, 'Arabic letter mark'],
  [0x200e, 'left-to-right mark'], [0x200f, 'right-to-left mark'], [0x202a, 'left-to-right embedding'],
  [0x202b, 'right-to-left embedding'], [0x202c, 'pop directional formatting'], [0x202d, 'left-to-right override'],
  [0x202e, 'right-to-left override'], [0x2066, 'left-to-right isolate'], [0x2067, 'right-to-left isolate'],
  [0x2068, 'first strong isolate'], [0x2069, 'pop directional isolate'],
  [0x00a0, 'no-break space'], [0x2007, 'figure space'], [0x202f, 'narrow no-break space'],
]);
const BIDI = /^[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]$/u;
const JOINER = /^[\u200c\u200d]$/u;
const INVISIBLE = /^[\u00ad\u200b\u2060\ufeff]$/u;
const NBSP = /^[\u00a0\u2007\u202f]$/u;
// Anything this rule could name; a string with none of it is passed over in one test.
const SUSPECT = /[\u00a0\u00ad\u061c\u200b-\u200f\u202a-\u202f\u2007\u2060\u2066-\u2069\ufeff\u0370-\u03ff\u0400-\u052f]/u;
// A joiner beside a letter of another script or an emoji is how that script or emoji is written: left alone.
const LATINISH = /^[\p{Script=Latin}\p{N}\p{P}\s]$/u;
const LATIN = /^\p{Script=Latin}$/u;
const LETTER = /^[\p{L}\p{M}]$/u;
const SPACE = /^\s$/u;
const RTL_TEXT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;
const RTL_LANG = /^(?:ar|arc|ckb|dv|fa|he|iw|ks|ps|sd|syr|ug|ur|yi)(?:-|$)|-(?:Arab|Hebr|Syrc|Thaa|Nkoo|Adlm)(?:-|$)/i;

// Cyrillic and Greek letters drawn as a Latin one, each to the Latin letter it looks like.
const LOOKALIKES = new Map();
for (const [from, to] of [
  ['\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0456\u0458\u0455\u0501\u04bb\u051b\u051d\u04cf', 'aeopcyxijsdhqwl'],
  ['\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0425\u0406\u0408\u0405', 'ABEKMHOPCTXIJS'],
  ['\u03bf\u03b9\u03bd\u0391\u0392\u0395\u0396\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a5\u03a7', 'oivABEZHIKMNOPTYX'],
]) [...from].forEach((c, i) => LOOKALIKES.set(c, to[i]));

const code = (c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
const named = (c) => `${code(c)} (${NAMES.get(c.codePointAt(0))})`;

/** Is a doc in `lang` written right to left (ar, he, fa, ur, ... or an Arab or Hebr script subtag). */
export const isRtlLang = (lang) => typeof lang === 'string' && RTL_LANG.test(lang);

/**
 * What in `text` is hidden or a lookalike: [{ at, c, kind, fixable }], `at` the code point index. In `code`
 * only bidi controls count; `rtl` (a right-to-left doc, or text holding right-to-left letters) keeps them.
 */
export function scan(text, { code: inCode = false, rtl = false } = {}) {
  const hits = [];
  if (!SUSPECT.test(text)) return hits;
  const chars = [...text];
  let start = -1;
  const word = (end) => {
    const letters = chars.slice(start, end);
    if (letters.some((c) => LATIN.test(c)) && letters.some((c) => LOOKALIKES.has(c))) {
      letters.forEach((c, i) => LOOKALIKES.has(c) && hits.push({ at: start + i, c, kind: 'lookalike', fixable: false }));
    }
    start = -1;
  };
  chars.forEach((c, i) => {
    const before = chars[i - 1];
    const after = chars[i + 1];
    if (BIDI.test(c)) {
      if (inCode || !rtl) hits.push({ at: i, c, kind: 'bidi', fixable: !inCode });
    } else if (inCode) return;
    else if (INVISIBLE.test(c) || (JOINER.test(c) && (before === undefined || LATINISH.test(before)) && (after === undefined || LATINISH.test(after)))) hits.push({ at: i, c, kind: 'invisible', fixable: true });
    else if (NBSP.test(c) && ((before !== undefined && SPACE.test(before)) || (after !== undefined && /^[ \t\n]$/.test(after)))) hits.push({ at: i, c, kind: 'space', fixable: false });
    if (LETTER.test(c)) {
      if (start === -1) start = i;
    } else if (start !== -1) word(i);
  });
  if (start !== -1) word(chars.length);
  return hits.sort((a, b) => a.at - b.at);
}

// The word around code point `at` in `chars`, hidden characters left out, for the message.
function around(chars, at) {
  let from = at;
  let to = at + 1;
  while (from > 0 && at - from < 20 && !SPACE.test(chars[from - 1])) from--;
  while (to < chars.length && to - at < 20 && !SPACE.test(chars[to])) to++;
  return chars.slice(from, to).filter((c) => !NAMES.has(c.codePointAt(0))).join('');
}

function message(hit, chars, where, show) {
  const place = `at character ${hit.at + 1}${where}, in "${show(around(chars, hit.at))}"`;
  if (hit.kind === 'lookalike') {
    const script = hit.c.codePointAt(0) < 0x0400 ? 'Greek' : 'Cyrillic';
    return `a Latin word mixes in the ${script} letter ${code(hit.c)}, which looks like "${LOOKALIKES.get(hit.c)}", ${place}; type the Latin letter, so search finds the word`;
  }
  if (hit.kind === 'space') return `${named(hit.c)} beside another space ${place}; keep one space`;
  const why = hit.kind === 'bidi' ? 'it can make the text show other than it reads' : 'it splits the word for search';
  return `${named(hit.c)} ${place}; remove it, as ${why}`;
}

// Each string inside code (a code block, or an inline code node) under `blocks`: { path, text }.
function codeStrings(blocks) {
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  const out = [];
  eachBlock(blocks, (block, path) => {
    const walk = (v, inCode, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (typeof v === 'string') return void (inCode && out.push({ path, text: v }));
      if (Array.isArray(v)) return v.forEach((x) => !nested.has(x) && walk(x, inCode, depth + 1));
      if (!isMap(v)) return;
      const here = inCode || isCode(v);
      for (const [k, x] of Object.entries(v)) if (k !== 'type' && k !== 'id' && k !== 'marks' && !nested.has(x)) walk(x, here, depth + 1);
    };
    walk(block, NOT_WORDS.includes(block.type), 0);
  });
  return out;
}

/** Each hidden character and lookalike letter under `blocks`, in prose, ids and code: { rule: 'hidden-characters', path, message }. */
export function hiddenProblems(blocks, lang, show = String) {
  const rtlDoc = isRtlLang(lang);
  const out = [];
  const add = (path, text, where, inCode) => {
    const hits = scan(text, { code: inCode, rtl: rtlDoc || RTL_TEXT.test(text) });
    if (!hits.length) return;
    const chars = [...text];
    for (const hit of hits) out.push({ rule: 'hidden-characters', path, message: message(hit, chars, where, show) });
  };
  for (const { path, holder, key } of spots(blocks)) add(path, holder[key], '', false);
  eachBlock(blocks, (b, path) => typeof b.id === 'string' && add(path, b.id, ' of the id', false));
  for (const { path, text } of codeStrings(blocks)) add(path, text, ' of the code', true);
  return out;
}

/**
 * Removes each zero-width character, soft hyphen and bidi control hiddenProblems names in prose under
 * `blocks`, in place; ids, code, lookalikes and spaces are left. Returns the fixes: { rule, path, message: 'U+200B -> removed' }.
 */
export function fixHidden(blocks, lang) {
  const rtlDoc = isRtlLang(lang);
  const fixes = [];
  for (const { path, holder, key } of spots(blocks)) {
    const text = holder[key];
    const gone = new Set(scan(text, { rtl: rtlDoc || RTL_TEXT.test(text) }).filter((h) => h.fixable).map((h) => h.at));
    if (!gone.size) continue;
    const chars = [...text];
    for (const at of gone) fixes.push({ rule: 'hidden-characters', path, message: `${code(chars[at])} -> removed` });
    holder[key] = chars.filter((_, i) => !gone.has(i)).join('');
  }
  return fixes;
}
