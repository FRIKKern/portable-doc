// SPDX-License-Identifier: Apache-2.0
// latin-abbreviations: e.g., i.e., etc., et al., cf., viz., vs. and via in a doc's English words, which many
// readers (e.g. and i.e. are often mixed up) and translation tools stumble on, and lint --fix writing the
// common ones as plain words. Off until lint.latinAbbreviations is true. No file or process access, as
// lint-core.js has none.

import { eachBlock } from './block-walk.js';
import { spots } from './lint-terms.js';

/** Each abbreviation latin-abbreviations names, with the plain words lint --fix writes for it; null: named only. */
export const LATIN = { 'e.g.': 'for example', 'i.e.': 'that is', 'etc.': 'and so on', 'vs.': 'versus', 'cf.': 'compare', 'et al.': null, 'viz.': null, via: null };
// Spellings without the inner dot, read as the abbreviation they stand for.
const SAME = { 'eg.': 'e.g.', 'ie.': 'i.e.' };
/** Every spelling lint.latinKeep takes. */
export const LATIN_NAMES = [...Object.keys(LATIN), ...Object.keys(SAME)];
// What to write for the ones fix leaves, as the message says it.
const ONLY = { 'et al.': '"and others" or "and colleagues"', 'viz.': '"namely"', via: '"through", "by" or "using"' };
const PATTERN = /(?<![\p{L}\p{N}_.])(?:e\.g\.|eg\.|i\.e\.|ie\.|etc\.|et al\.|cf\.|viz\.|vs\.|via)(?![\p{L}\p{N}_])/giu;
// Quoted words are someone else's: double quotes, straight, curly, low or guillemets. Each opening mark and
// the marks that close it, as /"[^"]*"|\u201c[^\u201d]*\u201d|\u201e[^\u201c\u201d]*[\u201c\u201d]|\u00ab[^\u00bb]*\u00bb/g reads them.
const CLOSES = new Map([['"', ['"']], ['\u201c', ['\u201d']], ['\u201e', ['\u201c', '\u201d']], ['\u00ab', ['\u00bb']]]);
// Blocks of quoted or cited words, left alone with every block inside them.
const LEFT = new Set(['blockquote', 'quote', 'pullquote', 'footnote']);
// A citation's et al.: a year right after it, as in Smith et al. (2020) or Smith et al., 2020.
// Sticky, read from the hit's end in place.
const CITED = /,?\s*\(?\d{4}/y;
const CAPITAL_NEXT = /\s+\p{Lu}/uy;

const nameOf = (hit) => SAME[hit.toLowerCase()] ?? hit.toLowerCase();
// The [start, end) spans of `text`'s quoted words, in order, as that regex's matchAll finds them, in linear time: the
// regex reads to the end of the text from every opening mark left open, and each mark's next closing mark is kept
// here, searched again only once the reading has passed it.
function quotedSpans(text) {
  const spans = [];
  const next = new Map();
  const after = (c, from) => {
    let at = next.get(c);
    if (at === undefined || (at !== -1 && at < from)) next.set(c, (at = text.indexOf(c, from)));
    return at;
  };
  for (let i = 0; i < text.length; i++) {
    const closes = CLOSES.get(text[i]);
    if (!closes) continue;
    let end = -1;
    for (const c of closes) {
      const at = after(c, i + 1);
      if (at !== -1 && (end === -1 || at < end)) end = at;
    }
    if (end === -1) continue;
    spans.push([i, end + 1]);
    i = end;
  }
  return spans;
}

const english = (lang) => typeof lang !== 'string' || lang.trim() === '' || /^en(?:[-_]|$)/i.test(lang.trim());

// The plain words for `hit` (named `name`) ending at `end` in `text`, its capital kept; etc. ending a sentence keeps its full stop.
function plain(hit, name, text, end) {
  let words = LATIN[name];
  if (/^\p{Lu}/u.test(hit)) words = words[0].toUpperCase() + words.slice(1);
  if (name === 'etc.' && (end === text.length || ((CAPITAL_NEXT.lastIndex = end), CAPITAL_NEXT.test(text)))) words += '.';
  return words;
}

// Calls found(path, hit, name, to) for each abbreviation in English words outside code, quotes, citations, addresses and
// `latinKeep`; `to` the plain words, or null when fix leaves it. A non-null return is written in place of the hit.
function eachHit(blocks, { latinAbbreviations, latinKeep, lang } = {}, found) {
  if (latinAbbreviations !== true || !english(lang)) return;
  const keep = new Set(Array.isArray(latinKeep) ? latinKeep.filter((k) => typeof k === 'string').map(nameOf) : []);
  // The path of each block left alone or inside one. eachBlock visits a block's nested blocks right after it, so
  // `inside[depth]` holds whether the block last visited at that depth is left alone or inside one: a block's own
  // answer is known from its parent's, not by cutting its path, which grows with the depth, at every / again.
  const left = new Set();
  const inside = [];
  eachBlock(blocks, (b, path, depth) => {
    inside.length = depth;
    inside.push((depth > 0 && inside[depth - 1]) || LEFT.has(b.type));
    if (inside[depth]) left.add(path);
  });
  for (const { path, holder, key } of spots(blocks)) {
    if (left.has(path)) continue;
    const text = holder[key];
    if (!/[a-z]\.|via/i.test(text)) continue;
    const quoted = quotedSpans(text);
    let q = 0;
    let out = '';
    let from = 0;
    for (const { 0: hit, index: at } of text.matchAll(PATTERN)) {
      const name = nameOf(hit);
      const end = at + hit.length;
      // Hits come in order and the spans do not overlap, so only the first span not ended by `at` can hold it.
      while (q < quoted.length && quoted[q][1] <= at) q++;
      if (keep.has(name) || (q < quoted.length && at > quoted[q][0])) continue;
      if (name === 'et al.' && ((CITED.lastIndex = end), CITED.test(text))) continue;
      const to = found(path, hit, name, LATIN[name] === null ? null : plain(hit, name, text, end));
      if (typeof to !== 'string') continue;
      out += text.slice(from, at) + to;
      from = end;
    }
    if (out) holder[key] = out + text.slice(from);
  }
}

/** latin-abbreviations' problems under `blocks`, one per abbreviation; `options` { latinAbbreviations, latinKeep, lang }: lint.latinAbbreviations (off unless true), lint.latinKeep and the doc's meta.lang (English or unset). */
export function latinProblems(blocks, options, show = String) {
  const out = [];
  eachHit(blocks, options, (path, hit, name) => {
    const write = LATIN[name] === null ? ONLY[name] : `"${LATIN[name]}"`;
    out.push({ rule: 'latin-abbreviations', path, message: `"${show(hit)}" trips up many readers and translation tools; write ${write}${LATIN[name] === null ? ' (lint --fix leaves it)' : ''}` });
  });
  return out;
}

/** lint --fix for latin-abbreviations, on `blocks` in place, marks kept: e.g., i.e., etc., vs. and cf. as plain words; [{ rule, path, message: 'from -> to' }]. */
export function fixLatin(blocks, options) {
  const fixes = [];
  eachHit(blocks, options, (path, hit, name, to) => {
    if (to !== null) fixes.push({ rule: 'latin-abbreviations', path, message: `${hit} -> ${to}` });
    return to;
  });
  return fixes;
}
