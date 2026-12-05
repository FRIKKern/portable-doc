// SPDX-License-Identifier: Apache-2.0
// lint's time-relative rule: words that go stale ("currently", "recently", "next month") named, so a doc
// says the date or version instead. Off until portable-doc.json sets lint.timeRelative. No file or process access.

import { eachBlock, isHeading } from './block-walk.js';
import { spots } from './lint-terms.js';

/** The English words and phrases time-relative names, unless lint.timeRelativeRemove takes some out. */
export const TIME_WORDS = ['currently', 'recently', 'new', 'newly', 'soon', 'upcoming', 'latest', 'at the moment', 'these days', 'next week', 'next month', 'next year', 'this year', 'last year', 'today', 'nowadays'];

// Quotes keep someone's words as said; headings are a doc's names, not claims about time.
const QUOTES = new Set(['blockquote', 'quote', 'pullquote', 'epigraph']);
const QUOTED = /"[^"\n]*"|\u201c[^\u201d\n]*\u201d|\u00ab[^\u00bb\n]*\u00bb|\u201e[^\u201c\u201d\n]*[\u201c\u201d]/g;
// Link words are left alone: they name a page.
const isLink = (n) => n.type === 'link' || (Array.isArray(n.marks) && n.marks.some((m) => m === 'link' || m?.type === 'link'));
// A sentence holding an ISO date (2026-12-04) or a version (v2, 2.4, 1.10.3) is anchored in time already.
const ANCHOR = /(?<![\p{L}\p{N}])(?:\d{4}-\d{2}-\d{2}|v\d+(?:\.\d+)*|\d+\.\d+(?:\.\d+)*)(?![\p{L}\p{N}])/iu;
const WORD = '[\\p{L}\\p{N}_]';
const escape = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const fold = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const english = (lang) => typeof lang !== 'string' || lang.trim() === '' || /^en(?:[-_]|$)/i.test(lang.trim());

/** The words time-relative names: TIME_WORDS for an English doc (meta.lang unset or en), none for another, then `add` in and `remove` out. */
export function timeWords(lang, add = [], remove = []) {
  const out = new Set((english(lang) ? TIME_WORDS : []).map(fold));
  for (const w of add ?? []) if (typeof w === 'string' && w.trim() !== '') out.add(fold(w));
  for (const w of remove ?? []) if (typeof w === 'string') out.delete(fold(w));
  return [...out];
}

// Each sentence of `text`: [start, end). A full stop, ! or ? and a space end one, as does a line break.
function sentences(text) {
  const out = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]+\s+|\n+/g)) {
    out.push([start, m.index + m[0].length]);
    start = m.index + m[0].length;
  }
  out.push([start, text.length]);
  return out;
}

/**
 * time-relative's problems under `blocks` when `on` is true: each word of timeWords(lang, add, remove) in
 * prose, outside code, quotes, link words and headings, in a sentence with no ISO date or version number.
 */
export function timeRelativeProblems(blocks, on, lang, add, remove, show = String) {
  const words = on === true ? timeWords(lang, add, remove) : [];
  if (!words.length) return [];
  const pattern = new RegExp(`(?<!${WORD})(?:${words.sort((a, b) => b.length - a.length).map((w) => w.split(' ').map(escape).join('\\s+')).join('|')})(?!${WORD})`, 'giu');
  // A heading or quote, and every block inside one: eachBlock visits a block's nested blocks right after it.
  const left = new Set();
  let inside = null;
  eachBlock(blocks, (b, path) => {
    if (inside !== null && path.startsWith(`${inside}/`)) return void left.add(path);
    inside = isHeading(b) || QUOTES.has(b.type) ? path : null;
    if (inside !== null) left.add(path);
  });
  // A block's text runs joined, so a sentence that spans bold or a link reads whole; other fields stand apart.
  const byBlock = new Map();
  for (const { path, holder, key } of spots(blocks, isLink)) {
    if (left.has(path)) continue;
    const before = byBlock.get(path) ?? '';
    byBlock.set(path, before + (holder.type === 'text' && key === 'value' ? '' : '\n') + holder[key]);
  }
  const out = [];
  for (const [path, all] of byBlock) {
    const text = all.replace(QUOTED, (q) => ' '.repeat(q.length));
    for (const [start, end] of sentences(text)) {
      const sentence = text.slice(start, end);
      if (ANCHOR.test(sentence)) continue;
      for (const { 0: hit } of sentence.matchAll(pattern)) out.push({ rule: 'time-relative', path, message: `"${show(hit)}" goes stale as time passes; say the date or version it holds for, such as "as of 2026-12-04" or "since version 2.4"` });
    }
  }
  return out;
}
