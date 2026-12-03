// SPDX-License-Identifier: Apache-2.0
// The words and ranking portable-doc search uses, and a reader for the index file `portable-doc index` writes.
// No imports at all, so a browser loads this one file as is: searchFile(index, words) ranks as search does.

const K1 = 1.2;
const B = 0.75;
const AROUND = 30; // characters of context before the first matched word
const SPAN = 90; // characters of snippet from there on
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const MARK = /\p{M}/gu;
// Letters with no accent for NFKD to drop, read as the plain letters people type for them, as MCP find folds them.
const LETTERS = { æ: 'ae', ø: 'o', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th', œ: 'oe' };

/** What an index file says it is, and the version of its layout this reader reads. */
export const INDEX_FORMAT = 'portable-doc-search';
export const INDEX_VERSION = 1;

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

/** One word's BM25 share of a section's score: `f` its count there, `df` the sections holding it, of `n`, `length` the section's, `average` all of theirs. */
export function bm25(f, df, n, length, average) {
  const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
  return (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * length) / (average || 1)));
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

/** A section's matched blocks ([{ path, text }]) as { snippet, blocks }: the snippet of the block holding most wanted words, and every matched block's path. */
export function matchOf(blocks, wanted) {
  const hits = blocks.filter((b) => wordsOf(b.text).some((w) => wanted.includes(w.word)));
  const best = hits.reduce((top, b) => (distinct(b.text, wanted) > distinct(top.text, wanted) ? b : top), hits[0]);
  return { snippet: best ? snippet(best.text, wanted) : '', blocks: hits.map((b) => b.path) };
}

/**
 * The sections of an index file (parsed) that hold a word of `query`, best first, ranked and cut as search ranks them:
 * { file, url, heading, anchor, path, score, snippet, blocks }, url null when the index was written without --base-url.
 */
export function searchFile(index, query, { limit = 10 } = {}) {
  if (index?.format !== INDEX_FORMAT || index.version !== INDEX_VERSION) throw new Error(`not a ${INDEX_FORMAT} index, version ${INDEX_VERSION}`);
  const { docs, sections, words } = index;
  const wanted = queryWords(query);
  const n = sections.length;
  let total = 0;
  for (const s of sections) total += s[4];
  const average = n ? total / n : 0;
  const scores = new Map();
  for (const word of wanted) {
    const list = Object.hasOwn(words, word) ? words[word] : [];
    for (let i = 0; i < list.length; i += 2) scores.set(list[i], (scores.get(list[i]) ?? 0) + bm25(list[i + 1], list.length / 2, n, sections[list[i]][4], average));
  }
  const rows = [...scores].filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return rows.slice(0, limit).map(([at, score]) => {
    const [doc, heading, anchor, path, , flat] = sections[at];
    const blocks = [];
    for (let i = 0; i < flat.length; i += 2) blocks.push({ path: flat[i], text: flat[i + 1] });
    return { file: docs[doc].file, url: docs[doc].url ?? null, heading, anchor, path, score: Math.round(score * 1000) / 1000, ...matchOf(blocks, wanted) };
  });
}
