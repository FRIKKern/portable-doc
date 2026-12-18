// SPDX-License-Identifier: Apache-2.0
// lint's repeated-word rule: the same word twice in a row ("the the"), in one text leaf or across
// neighbouring ones, and lint --fix taking one out with the marks kept. No file or process access.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { NOT_WORDS } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Inline nodes, and marks on a text leaf, that make it code or maths.
const CODE = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'equation']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : undefined);
const marksOf = (n) => (Array.isArray(n.marks) ? n.marks : []);
const isCode = (n) => CODE.has(n.type) || marksOf(n).some((m) => CODE.has(markName(m)));
const isLeaf = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && !isCode(n);
// The string fields a reader sees as words, outside text leaves.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];
// Doubled words that are often meant: "that that", "had had", Norwegian "det det".
const MEANT = new Set(['that', 'had', 'ha', 'bye', 'no', 'so', 'very', 'det']);
// A word and each copy of it right after it: "the the the" is one run, so one fix leaves one word.
const DOUBLE = /(?<![\p{L}\p{N}_])([\p{L}\p{N}]+)(?:\s+\1)+(?![\p{L}\p{N}_])/giu;

// Each run of strings a reader sees as one line of words under `blocks`, outside code and maths:
// { path, parts: [{ holder, key, list }] }, neighbouring text leaves of one list in one run.
function runs(blocks) {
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
    const walk = (v, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let parts = [];
        const flush = () => {
          if (parts.length) out.push({ path, parts });
          parts = [];
        };
        v.forEach((x) => {
          if (nested.has(x)) return flush();
          if (isLeaf(x)) return void parts.push({ holder: x, key: 'value', list: v });
          flush();
          walk(x, depth + 1);
        });
        return flush();
      }
      if (!isMap(v) || isCode(v)) return;
      if (isLeaf(v)) out.push({ path, parts: [{ holder: v, key: 'value', list: null }] });
      for (const key of FIELDS) if (typeof v[key] === 'string') out.push({ path, parts: [{ holder: v, key, list: null }] });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !nested.has(x)) walk(x, depth + 1);
    };
    walk(block, 0);
  });
  return out;
}

// The doubled words of one run: { words, word, cut: [from, to) }, word the one kept, cut offsets in its parts' joined text.
// The first copy is kept unless the last one's leaf has more marks, so a bold "the" after a plain one stays bold.
// Matches come in order, so the part a match starts or ends in is found by one pointer that only moves on, and the
// last copy's start by a walk back over it: each character is looked at a set number of times, not once per match.
const SPACE = /\s/;
function doubles(parts) {
  const text = parts.map((p) => p.holder[p.key]).join('');
  const ends = [];
  for (let i = 0, at = 0; i < parts.length; i++) ends.push((at += parts[i].holder[parts[i].key].length));
  let part = 0;
  // The part holding `offset`, the first whose end is past it; offsets asked for never go down.
  const partAt = (offset) => {
    while (ends[part] <= offset) part++;
    return parts[part];
  };
  const out = [];
  for (const m of text.matchAll(DOUBLE)) {
    const [all, first] = m;
    if (MEANT.has(first.toLowerCase()) || /^\p{N}+$/u.test(first)) continue;
    const start = m.index;
    // The last copy starts after the match's last white space (a copy is letters and digits only).
    let back = all.length;
    while (!SPACE.test(all[back - 1])) back--;
    const last = start + back;
    const startMarks = marksOf(partAt(start).holder).length;
    const keepLast = marksOf(partAt(last).holder).length > startMarks;
    out.push({ words: all.replace(/\s+/g, ' '), word: keepLast ? text.slice(last, start + all.length) : first, cut: keepLast ? [start, last] : [start + first.length, start + all.length] });
  }
  return out;
}

/** Each word twice in a row under `blocks`, outside code and maths: { rule: 'repeated-word', path, message }. */
export function repeatProblems(blocks, show = String) {
  const out = [];
  for (const { path, parts } of runs(blocks)) {
    for (const d of doubles(parts)) out.push({ rule: 'repeated-word', path, message: `"${show(d.words)}" has the word twice in a row; remove one` });
  }
  return out;
}

// Each part's string with the cuts (in order, apart, offsets in the parts' joined text) that reach it taken out, in
// one walk of the parts and the cuts together; a part no cut reaches is left as it is.
function cutParts(parts, cuts) {
  let next = 0;
  let at = 0;
  for (const p of parts) {
    const value = p.holder[p.key];
    const end = at + value.length;
    while (next < cuts.length && cuts[next][1] <= at) next++;
    const kept = [];
    let from = 0;
    for (let i = next; i < cuts.length && cuts[i][0] < end; i++) {
      const cutFrom = Math.max(cuts[i][0] - at, 0);
      const cutTo = Math.min(cuts[i][1] - at, value.length);
      if (cutFrom < cutTo) {
        kept.push(value.slice(from, cutFrom));
        from = cutTo;
      }
    }
    if (kept.length) p.holder[p.key] = kept.join('') + value.slice(from);
    at = end;
  }
}

/**
 * Takes one word of each pair out under `blocks`, in place, with the marks on the one kept; a text leaf
 * left empty is removed. Returns the fixes: { rule, path, message: 'the the -> the' }.
 */
export function fixRepeats(blocks) {
  const fixes = [];
  // The text leaves left empty, by the list they sit in: each list is walked once, at the end, not once per leaf.
  const emptied = new Map();
  for (const { path, parts } of runs(blocks)) {
    const found = doubles(parts);
    cutParts(parts, found.map((d) => d.cut));
    for (const d of found) fixes.push({ rule: 'repeated-word', path, message: `${d.words} -> ${d.word}` });
    for (const p of parts) {
      if (!p.list || p.holder[p.key] !== '') continue;
      if (!emptied.has(p.list)) emptied.set(p.list, new Set());
      emptied.get(p.list).add(p.holder);
    }
  }
  for (const [list, gone] of emptied) {
    let keep = 0;
    for (const x of list) if (!gone.has(x)) list[keep++] = x;
    list.length = keep;
  }
  return fixes;
}
