// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --readability`: sentences, sentence length and a reading ease score for a doc's
// prose. No file or process access, so the playground can bundle it as doc-stats.js is.

import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading } from './block-walk.js';
import { wordCount } from './doc-stats.js';

/** Block types that are not prose: they, and every block inside them, are left out. */
export const NOT_PROSE = ['asciicast', 'code', 'code-tabs', 'diff', 'equation', 'filetree', 'sheet', 'table', 'terminal'];

const round1 = (n) => Math.round(n * 10) / 10;
const wordsOf = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
// A list's bullet, number or task box at the start of a line is not a word of the sentence.
const MARKER = /^\s*(?:[-*+•]|\d+[.)]|\[[ xX]\])\s+/;

/** `text` cut into sentences: at . ! ? or … (a closing quote or bracket may follow) before a space, and at each line break. */
export function sentencesOf(text) {
  return text
    .split(/\n+/)
    .map((line) => line.replace(MARKER, '').replace(MARKER, ''))
    .flatMap((line) => line.split(/(?<=[.!?…]["'”’»)\]]*)\s+/u))
    .filter((s) => wordCount(s) > 0);
}

/** English syllables in `word` by the vowel-group rule: each run of vowels (y one) is one, a final silent e none, at least one. */
export function syllables(word) {
  const w = word.toLowerCase().replace(/[^\p{L}]/gu, '');
  let n = (w.match(/[aeiouy]+/g) ?? []).length;
  if (n > 1 && w.endsWith('e') && !w.endsWith('le')) n--;
  return Math.max(1, n);
}

/** Is `lang` English: absent (as most docs are), or a tag starting `en`. */
export const isEnglish = (lang) => typeof lang !== 'string' || /^en(?:-|$)/i.test(lang);

/**
 * Each sentence of the prose under `blocks`, in document order (code, terminal, tables and equations
 * left out, and headings, which are not sentences): { text, words, path }, path the JSON pointer of its block.
 */
export function proseSentences(blocks) {
  const visited = [];
  eachBlock(blocks, (b, path) => visited.push({ b, path }));
  let left = null;
  const list = [];
  visited.forEach(({ b, path }, i) => {
    // eachBlock visits a block's nested blocks right after it, so only the last block left out can hold this one.
    if (left !== null && path.startsWith(`${left}/`)) return;
    left = NOT_PROSE.includes(b.type) ? path : null;
    if (left !== null) return;
    // A block holding blocks is read through them, so no sentence counts twice.
    if (visited[i + 1]?.path.startsWith(`${path}/`) || isHeading(b)) return;
    for (const s of sentencesOf(toPlainText([b]))) list.push({ text: s, words: wordsOf(s), path });
  });
  return list;
}

/**
 * The readability of the prose under `blocks` (code, terminal, tables and equations left out, and
 * headings, which are not sentences): { sentences, averageWords, longestWords, longestPath, measure,
 * score }. measure is 'Flesch' (reading ease, higher is easier) for English `lang`, else 'LIX' (lower
 * is easier), which reads Norwegian, Swedish and Danish. longestPath is the JSON pointer of the block
 * holding the longest sentence, its top index moved by `offset`; it and score are null with no sentence.
 */
export function readability(blocks, lang, offset = 0) {
  const list = proseSentences(blocks).map(({ words, path }) => ({ words, at: path.replace(/^\/blocks\/(\d+)/, (_, n) => `/blocks/${Number(n) + offset}`) }));
  const english = isEnglish(lang);
  const measure = english ? 'Flesch' : 'LIX';
  if (!list.length) return { sentences: 0, averageWords: 0, longestWords: 0, longestPath: null, measure, score: null };
  let longest = list[0];
  for (const s of list) if (s.words.length > longest.words.length) longest = s;
  const words = list.flatMap((s) => s.words);
  const perSentence = words.length / list.length;
  const score = english
    ? 206.835 - 1.015 * perSentence - (84.6 * words.reduce((n, w) => n + syllables(w), 0)) / words.length
    : perSentence + (100 * words.filter((w) => (w.match(/\p{L}/gu) ?? []).length > 6).length) / words.length;
  return { sentences: list.length, averageWords: round1(perSentence), longestWords: longest.words.length, longestPath: longest.at, measure, score: round1(score) };
}

