// SPDX-License-Identifier: Apache-2.0
// meta --suggest-summary: a doc's summary drafted from its own sentences, each scored by the sum of its
// words' weights in the doc (count against how many of the docs hold the word, as related weighs words),
// the best kept in document order. No model, no network: the same docs give the same summaries.

import { wordWeights } from './commands/related.js';
import { proseSentences } from './readability.js';
import { wordsOf } from './search-reader.js';

/** The most characters (graphemes) a suggested summary holds, … included. */
export const MAX_SUMMARY = 600;

// Keys whose values are addresses or ids, not words a reader sees; callouts are asides, not the doc's gist.
const NOT_TEXT = new Set(['href', 'src', 'url', 'id']);
const ASIDES = new Set(['callout']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

// `blocks` with no callouts, link addresses, image sources or ids, so a sentence reads as its words.
function wordsOnly(blocks) {
  const kept = JSON.parse(
    JSON.stringify(blocks, function keep(key, value) {
      if (!Array.isArray(this) && NOT_TEXT.has(key)) return undefined;
      return Array.isArray(value) ? value.filter((v) => !(isMap(v) && ASIDES.has(v.type))) : value;
    }) ?? '[]',
  );
  return Array.isArray(kept) ? kept : [];
}

/** `text` cut to at most `most` graphemes, … included, after a whole word; a first word too long is cut inside. */
export function cutSummary(text, most = MAX_SUMMARY) {
  const parts = Array.from(graphemes.segment(text), (s) => s.segment);
  if (parts.length <= most) return text;
  const head = parts.slice(0, most - 1).join('');
  const space = /\s/.test(parts[most - 1]) ? head.length : head.search(/\s\S*$/);
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
}

/**
 * For `docs` ([{ file, doc }]): [{ doc, summary }] in the docs' order, each summary the doc's `sentences` best
 * prose sentences (headings, code, tables and callouts left out) in document order, cut at MAX_SUMMARY; ''
 * when no sentence holds a weighed word. A tie goes to the earlier sentence.
 */
export function suggestSummaries(docs, { sentences = 2 } = {}) {
  const { weights } = wordWeights(docs);
  return docs.map(({ file, doc }, i) => {
    const scored = proseSentences(wordsOnly(blocksOf(doc))).map((s, at) => {
      const text = s.text.replace(/\s+/g, ' ').trim();
      let score = 0;
      for (const word of new Set(wordsOf(text).map((w) => w.word))) score += weights[i].get(word) ?? 0;
      // Rounded, so sentences of the same words tie whatever order their weights were added in.
      return { text, at, score: Math.round(score * 1e6) };
    });
    const best = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, sentences);
    return { doc: file, summary: cutSummary(best.sort((a, b) => a.at - b.at).map((s) => s.text).join(' ')) };
  });
}

/** Is `summary` (a doc's meta.summary) missing or blank, so --write may fill it without --force. */
export const isEmptySummary = (summary) => summary === undefined || summary === null || (typeof summary === 'string' && summary.trim() === '');
