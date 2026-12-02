// SPDX-License-Identifier: Apache-2.0
// Ranking a doc's heading sections by how well they answer a few words: BM25 over folded words.
// No file or process access, so the search-index example can import it as the search command does.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';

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

const collapse = (s) => s.replace(/\s+/g, ' ').trim();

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
 * `blocks` split at each heading, nested ones too: [{ heading, anchor, path, blocks: [{ path, text }] }].
 * Blocks before the first heading make a section with heading, anchor and path null. A block is counted
 * once, as its own text with what it holds, unless it holds a heading: then the blocks inside it are.
 */
export function sectionsOf(blocks) {
  const heads = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) heads.push({ text: collapse(toPlainText([b])), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const names = anchors(heads);
  // Each path a heading sits under, so a block holding one is known without a scan of every heading.
  const holding = new Set();
  for (const { path } of heads) for (let i = path.indexOf('/', 1); i !== -1; i = path.indexOf('/', i + 1)) holding.add(path.slice(0, i));
  const sections = [{ heading: null, anchor: null, path: null, blocks: [] }];
  let covered = null;
  let h = 0;
  eachBlock(blocks, (b, path) => {
    if (covered !== null && path.startsWith(`${covered}/`)) return;
    if (isHeading(b)) {
      sections.push({ heading: heads[h].text, anchor: names[h], path, blocks: [] });
      h++;
      return;
    }
    if (holding.has(path)) return;
    covered = path;
    const text = collapse(toPlainText([b]));
    if (text !== '') sections.at(-1).blocks.push({ path, text });
  });
  return sections.filter((s) => s.heading !== null || s.blocks.length);
}

/** Each section of `blocks` as an index entry under `file`: { file, section, tf, length }. */
function entriesOf(file, blocks) {
  return sectionsOf(blocks).map((section) => {
    const tf = new Map();
    const count = (text, weight) => {
      for (const { word } of wordsOf(text)) tf.set(word, (tf.get(word) ?? 0) + weight);
    };
    if (section.heading !== null) count(section.heading, HEADING_WEIGHT);
    for (const b of section.blocks) count(b.text, 1);
    let length = 0;
    for (const n of tf.values()) length += n;
    return { file, section, tf, length };
  });
}

/** An index of the sections of many docs: add each doc, then rank. */
export function createIndex() {
  let entries = [];
  const docFreq = new Map();
  let totalLength = 0;
  const tally = (list, step) => {
    for (const e of list) {
      totalLength += step * e.length;
      for (const word of e.tf.keys()) {
        const df = (docFreq.get(word) ?? 0) + step;
        if (df) docFreq.set(word, df);
        else docFreq.delete(word);
      }
    }
  };
  return {
    /** Adds every section of `blocks`, under `file`. */
    add(file, blocks) {
      const added = entriesOf(file, blocks);
      tally(added, 1);
      for (const e of added) entries.push(e);
    },
    /** Replaces the sections under `file` with those of `blocks`, where the old ones stood (a new file goes last). */
    set(file, blocks) {
      const at = entries.findIndex((e) => e.file === file);
      const added = entriesOf(file, blocks);
      tally(entries.filter((e) => e.file === file), -1);
      tally(added, 1);
      if (at < 0) {
        for (const e of added) entries.push(e);
        return;
      }
      entries = [...entries.slice(0, at).filter((e) => e.file !== file), ...added, ...entries.slice(at).filter((e) => e.file !== file)];
    },
    /** Drops every section under `file`. */
    remove(file) {
      tally(entries.filter((e) => e.file === file), -1);
      entries = entries.filter((e) => e.file !== file);
    },
    /** The sections that hold a word of `query`, best first: { file, heading, anchor, path, score, snippet, blocks }. */
    search(query, { limit = 10 } = {}) {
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
    },
  };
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
