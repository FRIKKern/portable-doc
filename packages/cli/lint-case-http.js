// SPDX-License-Identifier: Apache-2.0
// lint's heading-case rule (sentence or title case, as portable-doc.json lint.headingCase sets it,
// and lint --fix rewriting the heading's text leaves) and its insecure-link rule (an http://
// address). No file or process access, as lint-core.js has none.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock, isHeading } from './block-walk.js';
import { links } from './link-list.js';

/** The cases lint.headingCase takes. */
export const HEADING_CASES = ['sentence', 'title'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const CODE = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'equation']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : undefined);
const isCode = (n) => CODE.has(n.type) || (Array.isArray(n.marks) && n.marks.some((m) => CODE.has(markName(m))));
// Words title case leaves lower inside a heading: articles, short conjunctions and prepositions.
const MINOR = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'on', 'to', 'up', 'via', 'per', 'vs']);
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;
const upperFirst = (w) => w[0].toUpperCase() + w.slice(1);
const lowerFirst = (w) => w[0].toLowerCase() + w.slice(1);
// A word in capitals (API) or with a capital past its first letter (GitHub, iOS) is a name, left as it is.
const isName = (w) => (w === w.toUpperCase() && w !== w.toLowerCase()) || /\p{Lu}/u.test(w.slice(1));

// A heading's text leaves, in order, outside code and maths: { holder, key }.
function leaves(heading) {
  const out = [];
  if (typeof heading.text === 'string') out.push({ holder: heading, key: 'text' });
  const walk = (v, depth) => {
    if (depth >= MAX_VALUE_DEPTH) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (!isMap(v) || isCode(v)) return;
    if (v.type === 'text' && typeof v.value === 'string') out.push({ holder: v, key: 'value' });
    else if (typeof v.text === 'string') out.push({ holder: v, key: 'text' });
    walk(v.children, depth + 1);
    walk(v.content, depth + 1);
  };
  walk(heading.content, 0);
  walk(heading.children, 0);
  return out;
}

// Each word of `parts` (strings in order) as `kase` wants it: [{ part, index, word, want }].
function cased(parts, kase, keep) {
  const words = [];
  let offset = 0;
  const full = parts.join('');
  parts.forEach((text, part) => {
    for (const m of text.matchAll(WORD)) words.push({ part, index: m.index, word: m[0], at: offset + m.index });
    offset += text.length;
  });
  return words.map((w, i) => {
    const before = i === 0 ? '' : full.slice(words[i - 1].at + words[i - 1].word.length, w.at);
    const start = i === 0 || before.includes(':');
    const { word } = w;
    let want = word;
    if (!/^\p{L}/u.test(word) || isName(word) || keep.has(word)) want = word;
    else if (kase === 'sentence') want = start ? word : lowerFirst(word);
    else if (start || i === words.length - 1 || !MINOR.has(word.toLowerCase())) want = upperFirst(word);
    else want = lowerFirst(word);
    return { ...w, want };
  });
}

// Each heading under `blocks` whose words are not in `kase`: { path, spots, words, before, after }.
function miscased(blocks, kase, terms) {
  if (!HEADING_CASES.includes(kase)) return [];
  const keep = new Set(Object.values(terms ?? {}).flatMap((t) => String(t).match(WORD) ?? []));
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (!isHeading(b)) return;
    const spots = leaves(b);
    const parts = spots.map((s) => s.holder[s.key]);
    const words = cased(parts, kase, keep);
    if (words.every((w) => w.want === w.word)) return;
    const fixed = parts.map((text, part) => {
      let s = text;
      for (const w of words.filter((x) => x.part === part).reverse()) s = s.slice(0, w.index) + w.want + s.slice(w.index + w.word.length);
      return s;
    });
    out.push({ path, spots, fixed, before: parts.join('').trim(), after: fixed.join('').trim() });
  });
  return out;
}

/** Each heading under `blocks` not in `kase` ('sentence' or 'title'; anything else checks none): { rule: 'heading-case', path, message }. Words of `terms`' values are left as they are. */
export function headingCaseProblems(blocks, kase, terms, show = String) {
  return miscased(blocks, kase, terms).map((h) => ({ rule: 'heading-case', path: h.path, message: `the heading "${show(h.before)}" is not in ${kase} case; write "${show(h.after)}"` }));
}

/** Puts each heading under `blocks` in `kase`, in place, its text leaves rewritten so their marks stay. Returns the fixes: { rule, path, message: 'Install The Tool -> Install the tool' }. */
export function fixHeadingCase(blocks, kase, terms) {
  return miscased(blocks, kase, terms).map((h) => {
    h.spots.forEach((s, i) => void (s.holder[s.key] = h.fixed[i]));
    return { rule: 'heading-case', path: h.path, message: `${h.before} -> ${h.after}` };
  });
}

const LOCAL = new Set(['localhost', '127.0.0.1']);

/** Each http:// address under `blocks` (a link, an image's src, a card's action), localhost and 127.0.0.1 aside: { rule: 'insecure-link', path, message }. Nothing is fetched. */
export function insecureLinks(blocks, show = String) {
  const out = [];
  for (const l of links(blocks)) {
    const href = l.href.trim();
    if (!/^http:\/\//i.test(href)) continue;
    let host = '';
    try {
      host = new URL(href).hostname;
    } catch {}
    if (LOCAL.has(host)) continue;
    out.push({ rule: 'insecure-link', path: l.path, message: `${show(href)} is sent unencrypted; use ${show(`https://${href.slice(7)}`)} if the site serves it` });
  }
  return out;
}
