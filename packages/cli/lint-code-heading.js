// SPDX-License-Identifier: Apache-2.0
// lint's code-language rule (a code block or code tab with no language) and heading-punctuation (a
// heading ending in . : ; or ,) with its --fix. No file or process access, as lint-core.js has none.

import { eachBlock, isHeading } from './block-walk.js';
import { leaves } from './lint-case.js';

/** The languages code-language takes as plain text on purpose, unless told otherwise. */
export const PLAIN_LANGUAGES = ['text', 'plain'];

/** The words heading-punctuation lets a heading end in, unless told otherwise. */
export const HEADING_ABBREVIATIONS = ['etc.', 'e.g.', 'i.e.', 'Inc.'];

// Names that say "no language": one outside the plain list counts as none, so a team writes one name for plain text.
const NO_LANGUAGE = new Set(['text', 'plain', 'plaintext', 'txt', 'none', 'nohighlight']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const nameOf = (v) => (typeof v === 'string' ? v.trim() : '');

// Why `language` counts as none, or null when it names a language (or a plain one on the list).
function missing(language, plain) {
  if (language === '') return 'has no language';
  const folded = language.toLowerCase();
  if (!NO_LANGUAGE.has(folded) || plain.some((p) => nameOf(p).toLowerCase() === folded)) return null;
  return `says "${language}", which names no language`;
}

/**
 * code-language's problems: each code block (lang, or language) and each code tab (language, or lang)
 * with no language, or a plain-text name not in `plain` (txt where the team writes text), at its block's path.
 */
export function codeLanguageProblems(blocks, plain = PLAIN_LANGUAGES, show = String) {
  const out = [];
  const tell = (path, what, why) => out.push({ rule: 'code-language', path, message: `${what} ${why}, so it is shown unhighlighted; name its language, such as bash or json${plain.length ? `, or ${show(nameOf(plain[0]))} for plain text` : ''}` });
  eachBlock(blocks, (b, path) => {
    if (b.type === 'code') {
      const why = missing(nameOf(b.lang ?? b.language), plain);
      if (why) tell(path, 'the code block', why);
    } else if (b.type === 'code-tabs' && Array.isArray(b.tabs)) {
      b.tabs.forEach((t, i) => {
        if (!isMap(t)) return;
        const why = missing(nameOf(t.language ?? t.lang), plain);
        const label = nameOf(t.label);
        if (why) tell(path, label ? `the code tab "${show(label)}"` : `code tab ${i + 1}`, why);
      });
    }
  });
  return out;
}

const MARKS = new Set(['.', ':', ';', ',']);

// How many marks end `text` (trimmed) that heading-punctuation flags: 0 for none, an ellipsis or a listed abbreviation.
function trailing(text, abbreviations) {
  const t = text.trimEnd();
  let n = 0;
  while (n < t.length && MARKS.has(t[t.length - 1 - n])) n++;
  if (n === 0 || t.endsWith('...')) return 0;
  const folded = t.toLowerCase();
  for (const a of abbreviations) {
    const word = nameOf(a).toLowerCase();
    if (word === '' || !folded.endsWith(word)) continue;
    const before = t.length - word.length - 1;
    if (before < 0 || !/[\p{L}\p{N}]/u.test(t[before])) return 0;
  }
  return n;
}

// Each heading that ends in a flagged mark: { path, parts, before, count }.
function punctuated(blocks, abbreviations) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (!isHeading(b)) return;
    const parts = leaves(b);
    const before = parts.map((p) => p.holder[p.key]).join('');
    const count = trailing(before, abbreviations);
    if (count) out.push({ path, parts, before, count });
  });
  return out;
}

/** heading-punctuation's problems: each heading whose words end in . : ; or , (not an ellipsis or a word in `abbreviations`). */
export function headingPunctuationProblems(blocks, abbreviations = HEADING_ABBREVIATIONS, show = String) {
  return punctuated(blocks, abbreviations).map((h) => {
    const text = h.before.trim();
    return { rule: 'heading-punctuation', path: h.path, message: `the heading "${show(text)}" ends in "${show(text.slice(-h.count))}", so it reads as a sentence in contents and anchors; write "${show(text.slice(0, -h.count).trimEnd())}"` };
  });
}

/** heading-punctuation's fix, in place: the trailing marks taken off the heading's last words, leaf by leaf so marks stay: { rule, path, message: 'Setup: -> Setup' }. */
export function fixHeadingPunctuation(blocks, abbreviations = HEADING_ABBREVIATIONS) {
  return punctuated(blocks, abbreviations).map((h) => {
    let count = h.count;
    for (let i = h.parts.length - 1; i >= 0 && count > 0; i--) {
      const { holder, key } = h.parts[i];
      const s = holder[key];
      let end = s.length;
      while (end > 0 && /\s/.test(s[end - 1])) end--;
      let cut = end;
      while (cut > 0 && count > 0 && MARKS.has(s[cut - 1])) [cut, count] = [cut - 1, count - 1];
      // Marks end where words or the leaf's start do: words before them stop the walk.
      holder[key] = s.slice(0, cut) + s.slice(end);
      if (cut > 0) break;
    }
    const text = h.before.trim();
    return { rule: 'heading-punctuation', path: h.path, message: `${text} -> ${text.slice(0, -h.count).trimEnd()}` };
  });
}
