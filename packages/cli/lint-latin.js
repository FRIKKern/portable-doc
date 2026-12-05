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
// Quoted words are someone else's: double quotes, straight, curly, low or guillemets.
const QUOTED = /"[^"]*"|\u201c[^\u201d]*\u201d|\u201e[^\u201c\u201d]*[\u201c\u201d]|\u00ab[^\u00bb]*\u00bb/g;
// Blocks of quoted or cited words, left alone with every block inside them.
const LEFT = new Set(['blockquote', 'quote', 'pullquote', 'footnote']);
// A citation's et al.: a year right after it, as in Smith et al. (2020) or Smith et al., 2020.
const CITED = /^,?\s*\(?\d{4}/;

const nameOf = (hit) => SAME[hit.toLowerCase()] ?? hit.toLowerCase();
const english = (lang) => typeof lang !== 'string' || lang.trim() === '' || /^en(?:[-_]|$)/i.test(lang.trim());

// The plain words for `hit` (named `name`) ending at `end` in `text`, its capital kept; etc. ending a sentence keeps its full stop.
function plain(hit, name, text, end) {
  let words = LATIN[name];
  if (/^\p{Lu}/u.test(hit)) words = words[0].toUpperCase() + words.slice(1);
  if (name === 'etc.' && (end === text.length || /^\s+\p{Lu}/u.test(text.slice(end)))) words += '.';
  return words;
}

// Calls found(path, hit, name, to) for each abbreviation in English words outside code, quotes, citations, addresses and
// `latinKeep`; `to` the plain words, or null when fix leaves it. A non-null return is written in place of the hit.
function eachHit(blocks, { latinAbbreviations, latinKeep, lang } = {}, found) {
  if (latinAbbreviations !== true || !english(lang)) return;
  const keep = new Set(Array.isArray(latinKeep) ? latinKeep.filter((k) => typeof k === 'string').map(nameOf) : []);
  const left = new Set();
  eachBlock(blocks, (b, path) => LEFT.has(b.type) && left.add(path));
  const inLeft = (path) => {
    for (let cut = path.length; cut > 0; cut = path.lastIndexOf('/', cut - 1)) if (left.has(path.slice(0, cut))) return true;
    return false;
  };
  for (const { path, holder, key } of spots(blocks)) {
    if (left.size && inLeft(path)) continue;
    const text = holder[key];
    if (!/[a-z]\.|via/i.test(text)) continue;
    const quoted = [...text.matchAll(QUOTED)].map((q) => [q.index, q.index + q[0].length]);
    let out = '';
    let from = 0;
    for (const { 0: hit, index: at } of text.matchAll(PATTERN)) {
      const name = nameOf(hit);
      const end = at + hit.length;
      if (keep.has(name) || quoted.some(([a, b]) => at > a && at < b)) continue;
      if (name === 'et al.' && CITED.test(text.slice(end))) continue;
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
