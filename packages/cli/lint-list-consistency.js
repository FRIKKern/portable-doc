// SPDX-License-Identifier: Apache-2.0
// lint's list-consistency rule: a list of three or more one-paragraph items where some end in a full
// stop and others do not, or some start with a capital letter and others lower-case, with its --fix
// making the fewer match the more. Off by default (lint-core.js OFF_BY_DEFAULT). No file or process
// access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { termWords } from './lint-case.js';
import { isCode } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list']);
const CODE = Symbol('code');
// A word as a reader sees it: letters and numbers, joined by an apostrophe or a hyphen.
const WORD = /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/u;

// A list item's text pieces in reading order, { holder, key, inline } for words (inline: the item's inline
// nodes when the piece sits in a mark or link) and CODE for code or maths; null for an item with blocks under it.
function piecesOf(items, i) {
  const item = items[i];
  if (typeof item === 'string') return [{ holder: items, key: i }];
  if (typeof item === 'number') return [];
  if (!Array.isArray(item) && !isMap(item)) return null;
  if (isMap(item) && Array.isArray(item.children) && item.children.some((c) => !isMap(c) || c.type !== 'paragraph' || toPlainText([c]).trim() !== '')) return null;
  const inline = Array.isArray(item) ? item : item.content;
  if (!Array.isArray(inline) || !inline.length) return isMap(item) && typeof item.text === 'string' ? [{ holder: item, key: 'text' }] : null;
  const out = [];
  const walk = (v, depth) => {
    if (depth > MAX_VALUE_DEPTH) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (!isMap(v)) return;
    if (isCode(v)) return void out.push(CODE);
    if (typeof v.value === 'string' && (v.type === 'text' || v.type === undefined)) out.push({ holder: v, key: 'value', inline: depth > 1 ? inline : null });
    walk(v.children, depth + 1);
  };
  walk(inline, 0);
  return out;
}

// The pieces with words or code, blank ones left out, so the first and last are what a reader sees first and last.
const seen = (pieces) => pieces.filter((p) => p === CODE || p.holder[p.key].trim() !== '');

// 'stop' (one full stop), 'none' (a letter or number) or null (?, !, :, an ellipsis, code or anything else) at the item's end.
function endOf(pieces) {
  const last = pieces.at(-1);
  if (!last || last === CODE) return null;
  // The words from the last code on, so a full stop after a link reads with the link's words.
  const s = pieces.slice(pieces.lastIndexOf(CODE) + 1).map((p) => p.holder[p.key]).join('').trimEnd();
  if (/[\p{L}\p{N}]$/u.test(s)) return 'none';
  return /[^.]\.$/u.test(s) ? 'stop' : null;
}

// 'upper' or 'lower' for the item's first letter, or null: code, a number, a name (a team term, iOS) or no letter.
function startOf(pieces, names) {
  const first = pieces[0];
  if (!first || first === CODE) return null;
  const word = WORD.exec(first.holder[first.key].trimStart())?.[0] ?? '';
  if (!/^\p{L}/u.test(word) || names.has(word) || /\p{Lu}/u.test([...word].slice(1).join(''))) return null;
  return /^\p{Lu}/u.test(word) ? 'upper' : /^\p{Ll}/u.test(word) ? 'lower' : null;
}

// The kind most items have, the first item's on a tie, and the items of the other kind.
function split(kinds) {
  const counted = kinds.map((k, i) => ({ k, i })).filter((x) => x.k !== null);
  const found = [...new Set(counted.map((x) => x.k))];
  if (found.length < 2) return null;
  const [a, b] = found;
  const many = counted.filter((x) => x.k === a).length >= counted.filter((x) => x.k === b).length ? a : b;
  return { many, few: counted.filter((x) => x.k !== many).map((x) => x.i) };
}

const named = (few) => (few.length === 1 ? `item ${few[0] + 1}` : `items ${few.map((i) => i + 1).join(', ')}`);
const them = (few) => (few.length === 1 ? 'it' : 'them');

// Each list of three or more one-paragraph items that mixes endings or first letters: { path, pieces, ends, starts }.
function mixed(blocks, terms) {
  const names = termWords(terms);
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (!LISTS.has(b.type) || !Array.isArray(b.items) || b.items.length < 3) return;
    const pieces = b.items.map((_, i) => piecesOf(b.items, i));
    if (pieces.some((p) => p === null)) return;
    const shown = pieces.map(seen);
    const ends = split(shown.map(endOf));
    const starts = split(shown.map((p) => startOf(p, names)));
    if (ends || starts) out.push({ path, pieces: shown, ends, starts });
  });
  return out;
}

/** list-consistency's problems: each list of three or more one-paragraph items mixing full stops and none at the end, or capital and lower-case first letters (code, numbers and terms left out). */
export function listConsistencyProblems(blocks, terms) {
  const out = [];
  for (const { path, ends, starts } of mixed(blocks, terms)) {
    if (ends) out.push({ rule: 'list-consistency', path, message: ends.many === 'stop' ? `the list's items end in a full stop but ${named(ends.few)}; end ${them(ends.few)} with one too` : `the list's items end with no full stop but ${named(ends.few)}; take ${ends.few.length === 1 ? 'its' : 'their'} full stop off` });
    if (starts) out.push({ rule: 'list-consistency', path, message: starts.many === 'upper' ? `the list's items start with a capital letter but ${named(starts.few)}; capitalise ${them(starts.few)}` : `the list's items start with a lower-case letter but ${named(starts.few)}; write ${them(starts.few)} lower-case unless a name starts ${them(starts.few)}` });
  }
  return out;
}

/** list-consistency's fix, in place: the fewer items get the full stop the more have, or lose it, and a lower-case first letter becomes a capital where most items start with one; marks kept: { rule, path, message: 'Run tests -> Run tests.' }. */
export function fixListConsistency(blocks, terms) {
  const fixes = [];
  for (const { path, pieces, ends, starts } of mixed(blocks, terms)) {
    const before = pieces.map((p) => p.filter((x) => x !== CODE).map((x) => x.holder[x.key]).join('').trim());
    const changed = new Set();
    const tail = new Set();
    for (const i of ends?.few ?? []) {
      const last = pieces[i].at(-1);
      const s = last.holder[last.key];
      const end = s.trimEnd().length;
      // A full stop goes after a mark or link, not into it.
      if (ends.many === 'stop' && last.inline) {
        last.inline.push({ type: 'text', value: '.' });
        tail.add(i);
      } else last.holder[last.key] = ends.many === 'stop' ? s.slice(0, end) + '.' + s.slice(end) : s.slice(0, end - 1) + s.slice(end);
      changed.add(i);
    }
    if (starts?.many === 'upper') {
      for (const i of starts.few) {
        const first = pieces[i][0];
        const s = first.holder[first.key];
        const at = s.length - s.trimStart().length;
        const letter = String.fromCodePoint(s.codePointAt(at));
        if (letter.toUpperCase().length !== letter.length) continue;
        first.holder[first.key] = s.slice(0, at) + letter.toUpperCase() + s.slice(at + letter.length);
        changed.add(i);
      }
    }
    for (const i of [...changed].sort((a, b) => a - b)) {
      const after = pieces[i].filter((x) => x !== CODE).map((x) => x.holder[x.key]).join('').trim() + (tail.has(i) ? '.' : '');
      fixes.push({ rule: 'list-consistency', path, message: `${before[i]} -> ${after}` });
    }
  }
  return fixes;
}
