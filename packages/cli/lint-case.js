// SPDX-License-Identifier: Apache-2.0
// lint's heading-case rule (sentence or title case, as portable-doc.json lint.headingCase sets) with
// its --fix, and insecure-link (an http:// address). No file or process access, as lint-core.js has none.

import { eachBlock, isHeading } from './block-walk.js';
import { links } from './link-list.js';
import { isCode } from './lint-terms.js';

/** The cases lint.headingCase (MCP lint heading_case) takes. */
export const HEADING_CASES = ['sentence', 'title'];

// Short words title case leaves lower, unless first, last or after a colon.
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'via', 'vs']);
const WORD = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;

/** The heading's text leaves a reader sees, in order, code and maths left out: { holder, key }. */
export function leaves(b) {
  const out = [];
  const walk = (v, depth) => {
    if (depth > 64) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (!isMap(v) || isCode(v)) return;
    if (typeof v.value === 'string' && (v.type === 'text' || v.type === undefined)) out.push({ holder: v, key: 'value' });
    walk(v.children, depth + 1);
  };
  if (Array.isArray(b.content) && b.content.length) walk(b.content, 0);
  else if (typeof b.text === 'string') out.push({ holder: b, key: 'text' });
  return out;
}

// A name, not a word to recase: all caps (API), a capital after the first letter (GitHub, iOS), I, or a team term.
const kept = (w, keep) => keep.has(w) || w === 'I' || /^I['’]/u.test(w) || UPPER.test([...w].slice(1).join(''));

/** `text` in `mode` case: each word after the first (sentence) or each word (title) recased; names and terms kept. */
export function recase(text, mode, keep = new Set()) {
  const words = [...text.matchAll(WORD)];
  let out = '';
  let from = 0;
  words.forEach((m, n) => {
    const w = m[0];
    const end = n ? words[n - 1].index + words[n - 1][0].length : 0;
    const colon = n > 0 && text.slice(end, m.index).includes(':');
    const first = String.fromCodePoint(w.codePointAt(0));
    let want = first;
    if (!kept(w, keep) && /\p{L}/u.test(first)) {
      if (mode === 'sentence') want = n === 0 || colon ? first : first.toLowerCase();
      else {
        const minor = n > 0 && n < words.length - 1 && !colon && MINOR.has(w.toLowerCase());
        want = minor ? first.toLowerCase() : first.toUpperCase();
      }
    }
    if (want === first || want.length !== first.length) return;
    out += text.slice(from, m.index) + want;
    from = m.index + first.length;
  });
  return out + text.slice(from);
}

// The words a team's terms list puts in ({ "Github": "GitHub" } keeps GitHub), each whole word too.
export const termWords = (terms) => new Set(Object.values(terms ?? {}).flatMap((t) => (typeof t === 'string' ? [t, ...t.split(/\s+/)] : [])));

// Each heading's leaves, its text, and its text in `mode` case: { path, parts, before, after }.
function headingCases(blocks, mode, terms) {
  if (!HEADING_CASES.includes(mode)) return [];
  const keep = termWords(terms);
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (!isHeading(b)) return;
    const parts = leaves(b);
    const before = parts.map((p) => p.holder[p.key]).join('');
    const after = recase(before, mode, keep);
    if (after !== before) out.push({ path, parts, before, after });
  });
  return out;
}

/** heading-case's problems: each heading not in `mode` case ('sentence' or 'title'; none when unset). */
export function caseProblems(blocks, mode, terms, show = String) {
  return headingCases(blocks, mode, terms).map((h) => ({ rule: 'heading-case', path: h.path, message: `the heading "${show(h.before.trim())}" is not in ${mode} case; write "${show(h.after.trim())}"` }));
}

/** Recases each heading not in `mode` case, in place, leaf by leaf so marks stay: { rule, path, message: 'Install The Tool -> Install the tool' }. */
export function fixCases(blocks, mode, terms) {
  return headingCases(blocks, mode, terms).map((h) => {
    let at = 0;
    for (const p of h.parts) {
      const length = p.holder[p.key].length;
      p.holder[p.key] = h.after.slice(at, at + length);
      at += length;
    }
    return { rule: 'heading-case', path: h.path, message: `${h.before.trim()} -> ${h.after.trim()}` };
  });
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The https form of an http:// address to a host other than this machine, else null. */
export function secureForm(href) {
  const m = /^\s*http:\/\/([^/?#]*)/i.exec(href);
  if (!m) return null;
  const host = m[1].replace(/^.*@/, '').replace(/:\d*$/, '').toLowerCase();
  return host === '' || LOCAL.has(host) ? null : href.trim().replace(/^http:/i, 'https:');
}

/** insecure-link's problems: each http:// address in a link, an image's src or a card's action; nothing is fetched. */
export function insecureProblems(blocks, show = String) {
  const out = [];
  for (const l of links(blocks)) {
    const https = secureForm(l.href);
    if (https) out.push({ rule: 'insecure-link', path: l.path, message: `the address ${show(l.href)} is not encrypted; use ${show(https)} if the site serves it` });
  }
  return out;
}
