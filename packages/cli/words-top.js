// SPDX-License-Identifier: Apache-2.0
// `portable-doc words --top`: the words, or two-word phrases, docs use most, common words left out.

import { toPlainText } from '@portable-doc/text';
import { STOP_WORDS, fold } from './search-reader.js';
import { shown } from './words.js';

/** A word: a run of letters and digits in any script, with single apostrophes or hyphens inside it. */
export const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** Block and inline types whose text is code, never counted. */
export const CODE_TYPES = ['code', 'code-tabs', 'terminal', 'diff'];
// Keys whose values are addresses or ids, not text: dropped before the doc is read as plain text.
const NOT_TEXT = new Set(['href', 'src', 'url', 'id']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const byCount = (a, b) => b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0);

/** The plain text of `blocks` with no code (blocks of a type in `skip`, inline code) and no link addresses, image sources or ids. */
export function proseText(blocks, skip) {
  const kept = JSON.parse(
    JSON.stringify(blocks, function keep(key, value) {
      if (!Array.isArray(this) && NOT_TEXT.has(key)) return undefined;
      return Array.isArray(value) ? value.filter((v) => !(isMap(v) && skip.has(v.type))) : value;
    }) ?? '[]',
  );
  return Array.isArray(kept) ? toPlainText(kept) : '';
}

/**
 * Each word (or, with `bigrams`, each two words side by side on one line with only spaces between)
 * of `text`, folded as search folds words: { counts: Map key → { word, count }, total }. A word or
 * phrase with a common word in it is not counted; `total` counts every word or pair, common ones too.
 */
export function countTop(text, { bigrams = false } = {}) {
  const counts = new Map();
  let total = 0;
  let last = null; // the word before, with where it ended
  for (const m of text.matchAll(WORD)) {
    const key = fold(m[0]);
    const word = m[0].normalize('NFC').toLowerCase();
    const common = STOP_WORDS.has(key);
    if (bigrams) {
      const joined = last !== null && /^[ \t\u00a0]+$/.test(text.slice(last.end, m.index));
      if (joined) total++;
      if (joined && !common && !last.common) add(counts, `${last.key} ${key}`, `${last.word} ${word}`, 1);
      last = { key, word, common, end: m.index + m[0].length };
    } else {
      total++;
      if (!common) add(counts, key, word, 1);
    }
  }
  return { counts, total };
}

function add(counts, key, word, n) {
  const had = counts.get(key);
  if (had) had.count += n;
  else counts.set(key, { word, count: n });
}

/** Adds `from` (as countTop gives) into `into`. */
export function addCounts(into, from) {
  for (const [key, { word, count }] of from.counts) add(into.counts, key, word, count);
  into.total += from.total;
  return into;
}

/**
 * The `top` most used of `counts` ({ counts, total }): [{ word, count, share }], by count, then by word.
 * A word ending in s counts with the same word without it when both are used (deploys with deploy).
 * `share` is the count over `total`, rounded to 4 places; rows under `min` are left out.
 */
export function topRows({ counts, total }, { top = 30, min = 1 } = {}) {
  const merged = new Map(Array.from(counts, ([key, r]) => [key, { word: r.word, count: r.count }]));
  for (const [key, row] of counts) {
    if (key.length < 4 || !key.endsWith('s') || key.endsWith('ss')) continue;
    const one = merged.get(key.slice(0, -1));
    if (!one) continue;
    one.count += row.count;
    merged.delete(key);
  }
  return [...merged.values()]
    .filter((r) => r.count >= min)
    .sort(byCount)
    .slice(0, top)
    .map((r) => ({ word: r.word, count: r.count, share: total ? Math.round((r.count / total) * 10000) / 10000 : 0 }));
}

/** One row as text: count, word and share of all words as a percent. */
export const topLine = (r) => `${r.count}  ${shown(r.word)}  ${(r.share * 100).toFixed(1)}%\n`;
