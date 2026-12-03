// SPDX-License-Identifier: Apache-2.0
// Answering a few words as `portable-doc search` ranks them: BM25 over folded words, a snippet around the
// first match. No node: imports, so a browser loads it as @portable-doc/cli/search-reader with the file
// `portable-doc index` writes, and search-index.js ranks a folder with these same functions.

const K1 = 1.2;
const B = 0.75;
const AROUND = 30; // characters of context before the first matched word
const SPAN = 90; // characters of snippet from there on
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const MARK = /\p{M}/gu;
// Letters with no accent for NFKD to drop, read as the plain letters people type for them, as MCP find folds them.
const LETTERS = { æ: 'ae', ø: 'o', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th', œ: 'oe' };

/** What the index file says it is, and the one version this reader reads. */
export const INDEX_FORMAT = 'portable-doc-search-index';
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

/**
 * The `entries` ({ file, section: { heading, anchor, path, blocks: [{ path, text }] }, tf, length }) that hold
 * a word of `query`, best first, at most `limit`: { file, heading, anchor, path, score, snippet, blocks }.
 * `docFreq` is how many entries hold each word and `totalLength` the sum of their lengths.
 */
export function rank(entries, docFreq, totalLength, query, limit = 10) {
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

/**
 * The index `portable-doc index` wrote (its parsed JSON), ready to answer: { docs, search(query, { limit }) }.
 * The file is { format, version, docs: [{ path, url? }], sections: [{ d, h, a, p, t, b }] }: d the doc's
 * place in docs, h a, p the heading, its anchor and block path (null before the first heading), t each
 * word's weight, b the [path, text] of each block. A row gains `url`, the page at its anchor, when the
 * doc has one. Throws for a file of another format or version.
 */
export function readIndex(index) {
  if (index?.format !== INDEX_FORMAT || index.version !== INDEX_VERSION) throw new Error(`not a ${INDEX_FORMAT} version ${INDEX_VERSION} file`);
  const docFreq = new Map();
  let totalLength = 0;
  const entries = index.sections.map((s) => {
    const tf = new Map(Object.entries(s.t));
    let length = 0;
    for (const [word, n] of tf) {
      length += n;
      docFreq.set(word, (docFreq.get(word) ?? 0) + 1);
    }
    totalLength += length;
    return { file: index.docs[s.d].path, url: index.docs[s.d].url, section: { heading: s.h, anchor: s.a, path: s.p, blocks: s.b.map(([path, text]) => ({ path, text })) }, tf, length };
  });
  const urls = new Map(entries.map((e) => [e.file, e.url]));
  return {
    docs: index.docs,
    search(query, { limit = 10 } = {}) {
      return rank(entries, docFreq, totalLength, query, limit).map((row) => {
        const url = urls.get(row.file);
        return url === undefined ? row : { ...row, url: row.anchor === null ? url : `${url}#${encodeURIComponent(row.anchor)}` };
      });
    },
  };
}
