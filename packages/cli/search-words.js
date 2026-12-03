// SPDX-License-Identifier: Apache-2.0
// The words and the ranking search uses: folding, stop words, BM25 and snippets. No imports at all,
// so search-reader.js can load in a browser and rank the same way search-index.js does.

const K1 = 1.2;
const B = 0.75;
export const HEADING_WEIGHT = 3; // a word in the heading counts as this many in the body
const AROUND = 30; // characters of context before the first matched word
const SPAN = 90; // characters of snippet from there on
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const MARK = /\p{M}/gu;
// Letters with no accent for NFKD to drop, read as the plain letters people type for them, as MCP find folds them.
const LETTERS = { æ: 'ae', ø: 'o', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th', œ: 'oe' };

/** `word` folded for matching: lowercase, accents dropped (NFKD), æ as ae, ø as o, ß as ss, … */
export const fold = (word) =>
  word
    .toLowerCase()
    .normalize('NFKD')
    .replace(MARK, '')
    .replace(/[æøßłđðþœ]/g, (c) => LETTERS[c]);

// Small English and Norwegian lists of words too common to rank by, folded.
export const STOP_WORDS = new Set(
  (
    'a an and are as at be by can do does for from how i if in into is it its my not of on or so that the their then there these this to was we what when where which who why will with you your ' +
    'av da de deg den der det dette du eller en er et for fra har hva hvor hvordan hvorfor i ikke jeg kan med meg men nar noe og om pa seg som til var vi a at'
  ).split(' '),
);

/** Each word of `text` with where it starts and ends: { word (folded), at, end }; stop words left out. */
export function wordsOf(text) {
  const out = [];
  for (const m of text.matchAll(WORD)) {
    const word = fold(m[0]);
    if (word !== '' && !STOP_WORDS.has(word)) out.push({ word, at: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** The distinct folded words of `query`, stop words left out. */
export const queryWords = (query) => [...new Set(wordsOf(query).map((w) => w.word))];

/**
 * The entries that hold a word of `query`, best first, as search prints them: { file, heading, anchor, path, score,
 * snippet, blocks }, and url when the entry has one. Each entry is { file, url?, section: { heading, anchor, path,
 * blocks: [{ path, text }] }, tf: Map of word to weight, length }; docFreq maps a word to the entries holding it.
 */
export function rank(entries, docFreq, totalLength, query, limit) {
  const wanted = queryWords(query);
  const n = entries.length;
  const average = n ? totalLength / n : 0;
  const rows = [];
  entries.forEach((e, order) => {
    let score = 0;
    for (const word of wanted) {
      const f = e.tf.get(word);
      if (!f) continue;
      const df = docFreq.get(word);
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * e.length) / (average || 1)));
    }
    if (score > 0) rows.push({ e, order, score });
  });
  rows.sort((a, b) => b.score - a.score || a.order - b.order);
  return rows.slice(0, limit).map(({ e, score }) => {
    const hits = e.section.blocks.filter((b) => wordsOf(b.text).some((w) => wanted.includes(w.word)));
    const best = hits.reduce((top, b) => (distinct(b.text, wanted) > distinct(top.text, wanted) ? b : top), hits[0]);
    return {
      file: e.file,
      heading: e.section.heading,
      anchor: e.section.anchor,
      path: e.section.path,
      score: Math.round(score * 1000) / 1000,
      snippet: best ? snippet(best.text, wanted) : '',
      blocks: hits.map((b) => b.path),
      ...(e.url === undefined ? {} : { url: e.section.anchor === null ? e.url : `${e.url}#${e.section.anchor}` }),
    };
  });
}

const distinct = (text, wanted) => new Set(wordsOf(text).filter((w) => wanted.includes(w.word)).map((w) => w.word)).size;
const lowSurrogate = (s, i) => /[\udc00-\udfff]/.test(s[i] ?? '');

/** `text` around its first matched word, up to AROUND characters before and SPAN after, each matched word as **word**. */
export function snippet(text, wanted) {
  const hits = wordsOf(text).filter((w) => wanted.includes(w.word));
  if (!hits.length) return '';
  let from = Math.max(0, hits[0].at - AROUND);
  let to = Math.min(text.length, hits[0].at + SPAN);
  if (lowSurrogate(text, from)) from--;
  if (lowSurrogate(text, to)) to++;
  let out = from > 0 ? '…' : '';
  let at = from;
  for (const w of hits) {
    if (w.at < from || w.end > to) continue;
    out += `${text.slice(at, w.at)}**${text.slice(w.at, w.end)}**`;
    at = w.end;
  }
  return `${out}${text.slice(at, to)}${to < text.length ? '…' : ''}`;
}
