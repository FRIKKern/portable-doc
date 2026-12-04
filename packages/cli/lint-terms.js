// SPDX-License-Identifier: Apache-2.0
// lint's terms rule: a team's word list ({ "e-mail": "email" }) held against a doc's words, and
// lint --fix putting the preferred word in. No file or process access, as lint-core.js has none.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Block types whose words are code or maths: they, and every block inside them, are left alone. */
export const NOT_WORDS = ['asciicast', 'code', 'code-tabs', 'diff', 'equation', 'filetree', 'terminal'];
// Inline nodes, and marks on a text leaf, that make it code or maths.
const CODE = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'equation']);
// The string fields a reader sees as words; addresses (href, src) never.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : undefined);
/** Is inline node `n` code or maths: its type, or a mark on it. */
export const isCode = (n) => CODE.has(n.type) || (Array.isArray(n.marks) && n.marks.some((m) => CODE.has(markName(m))));
// A word character in any script: a term matches only with none next to it.
const WORD = '[\\p{L}\\p{N}_]';
const escape = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** A global RegExp matching each key of `terms` as a whole word, case and all; null when there are none. */
export function termsPattern(terms) {
  const keys = Object.keys(terms ?? {}).sort((a, b) => b.length - a.length);
  return keys.length ? new RegExp(`(?<!${WORD})(?:${keys.map(escape).join('|')})(?!${WORD})`, 'gu') : null;
}

/**
 * Is the use of `from` at `at` in `text` already inside the word the team puts in, `to` (Node in
 * Node.js for { "Node": "Node.js" }): left alone, so a second fix changes nothing.
 */
function inPlace(text, at, from, to) {
  for (let k = to.indexOf(from); k !== -1; k = to.indexOf(from, k + 1)) if (k <= at && text.startsWith(to, at - k)) return true;
  return false;
}

/** Each string a reader sees under `blocks`, outside code and maths and any node `leave` picks: { path, holder, key }, path the block's. terms --suggest reads its words here too. */
export function spots(blocks, leave = () => false) {
  // The blocks eachBlock visits, known by the object, not by a path string, which grows with the depth.
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  let left = null;
  const out = [];
  eachBlock(blocks, (block, path) => {
    // eachBlock visits a block's nested blocks right after it, so only the last block left out can hold this one.
    if (left !== null && path.startsWith(`${left}/`)) return;
    left = NOT_WORDS.includes(block.type) ? path : null;
    if (left !== null) return;
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) return v.forEach((x) => !nested.has(x) && walk(x, depth + 1));
      if (!isMap(v) || isCode(v) || leave(v)) return;
      for (const key of v.type === 'text' ? ['value', ...FIELDS] : FIELDS) if (typeof v[key] === 'string') out.push({ path, holder: v, key });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !nested.has(x)) walk(x, depth + 1);
    };
    walk(block, 0);
  });
  return out;
}

/** Each use of a key of `terms` under `blocks`, outside code, maths and addresses: { rule: 'terms', path, message }. */
export function termProblems(blocks, terms, show = String) {
  const pattern = termsPattern(terms);
  if (!pattern) return [];
  const words = new Map(Object.entries(terms));
  const out = [];
  for (const { path, holder, key } of spots(blocks)) {
    for (const { 0: hit, index } of holder[key].matchAll(pattern)) if (!inPlace(holder[key], index, hit, words.get(hit))) out.push({ rule: 'terms', path, message: `"${show(hit)}" is not the word the team uses; write "${show(words.get(hit))}"` });
  }
  return out;
}

/**
 * Puts the preferred word of `terms` in place of each use under `blocks`, in place. A text leaf keeps
 * its marks, so a bold e-mail becomes a bold email; a use already inside its word (Node in Node.js) is
 * left. Returns the fixes: { rule, path, message: 'e-mail -> email' }.
 */
export function fixTerms(blocks, terms) {
  const pattern = termsPattern(terms);
  if (!pattern) return [];
  const words = new Map(Object.entries(terms));
  const fixes = [];
  for (const { path, holder, key } of spots(blocks)) {
    holder[key] = holder[key].replace(pattern, (hit, at, text) => {
      if (inPlace(text, at, hit, words.get(hit))) return hit;
      fixes.push({ rule: 'terms', path, message: `${hit} -> ${words.get(hit)}` });
      return words.get(hit);
    });
  }
  return fixes;
}

/** Is `terms` a word list: an object of non-empty words, each to another non-empty word. Returns what is wrong, or null. */
export function termsWrong(terms) {
  if (!isMap(terms)) return 'must be an object of words, such as { "e-mail": "email" }';
  for (const [from, to] of Object.entries(terms)) {
    if (from.trim() === '') return 'cannot hold an empty word';
    if (typeof to !== 'string' || to.trim() === '') return `must give "${from}" a word to use instead`;
    if (to === from) return `gives "${from}" itself`;
  }
  return null;
}
