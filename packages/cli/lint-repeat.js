// SPDX-License-Identifier: Apache-2.0
// lint's repeated-word rule: the same word twice in a row ("the the"), in one text leaf or across
// neighbouring ones (a bold "the" after a plain "the"), and lint --fix taking one out. No file or
// process access, as lint-core.js has none.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { NOT_WORDS, isCode } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLeaf = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string';
// The string fields a reader sees as words, each read on its own; addresses (href, src) never.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
// A word of letters and digits, only white space before its repeat, and no word character, apostrophe or hyphen either side.
const REPEAT = /(?<![\p{L}\p{M}\p{N}_'’-])([\p{L}\p{M}\p{N}]+)\s+(?=(\1)(?![\p{L}\p{M}\p{N}_'’-]))/giu;
/** Words that are right twice in a row: "that that", "had had", "bye bye". */
export const KNOWN_PAIRS = new Set(['that', 'had', 'bye', 'ha', 'no', 'so', 'very', 'yes']);

// Each run of words a reader reads in one go under `blocks`, outside code and maths: { path, pieces: [{ holder, key, list }] }.
// The text leaves of one inline list, a link's words among them, make one run; a title, caption or alt is its own.
function runs(blocks) {
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const left = [];
  const out = [];
  eachBlock(blocks, (block, path) => {
    if (left.some((p) => path.startsWith(`${p}/`))) return;
    if (NOT_WORDS.includes(block.type)) return void left.push(path);
    const inline = (list, run, depth) => {
      for (const n of list) {
        if (isLeaf(n) && !isCode(n)) run.push({ holder: n, key: 'value', list });
        else if (isMap(n) && !isCode(n) && Array.isArray(n.children ?? n.content) && depth < MAX_VALUE_DEPTH) inline(n.children ?? n.content, run, depth + 1);
        else if (run.length) out.push({ path, pieces: run.splice(0) });
      }
      return run;
    };
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v) && v.some(isLeaf)) {
        const run = inline(v, [], depth);
        if (run.length) out.push({ path, pieces: run });
        return;
      }
      if (Array.isArray(v)) return v.forEach((x, i) => !paths.has(`${at}/${i}`) && walk(x, `${at}/${i}`, depth + 1));
      if (!isMap(v) || isCode(v)) return;
      for (const key of FIELDS) if (typeof v[key] === 'string') out.push({ path, pieces: [{ holder: v, key, list: null }] });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out;
}

const joined = (pieces) => pieces.map((p) => p.holder[p.key]).join('');

// Each repeat in one run's words, last first: { at, next, first, second }, `at` the first word's offset, `next` the second's.
function repeats(text) {
  const out = [];
  for (const m of text.matchAll(REPEAT)) {
    const word = m[1].toLowerCase();
    if (/^\p{N}+$/u.test(word) || KNOWN_PAIRS.has(word)) continue;
    out.push({ at: m.index, next: m.index + m[0].length, first: m[1], second: m[2] });
  }
  return out.reverse();
}

/** Each word said twice in a row under `blocks`, outside code and maths: { rule: 'repeated-word', path, message }. */
export function repeatProblems(blocks, show = String) {
  const out = [];
  for (const { path, pieces } of runs(blocks)) {
    for (const r of repeats(joined(pieces)).reverse()) out.push({ rule: 'repeated-word', path, message: `"${show(`${r.first} ${r.second}`)}" says a word twice; take one out` });
  }
  return out;
}

// Writes `text` in place of the characters from..to (to > from) of the run's words, in the first piece they touch; each piece keeps its marks.
function splice(pieces, from, to, text) {
  let start = 0;
  for (const p of pieces) {
    const value = p.holder[p.key];
    const end = start + value.length;
    if (end > from && start < to) {
      p.holder[p.key] = value.slice(0, Math.max(from - start, 0)) + text + value.slice(Math.min(to, end) - start);
      text = '';
    }
    start = end;
  }
}

/**
 * Takes each word said twice out of `blocks`, in place: the first copy and the space after it go and
 * the second takes the first's spelling, so it keeps its own marks (a bold "the" after a plain one stays
 * bold). A text leaf left empty goes; a repeat whose fix would leave a link with no words is left for a
 * person. Returns the fixes: { rule, path, message: 'the the -> the' }.
 */
export function fixRepeats(blocks) {
  const fixes = [];
  for (const { path, pieces } of runs(blocks)) {
    const done = [];
    const gone = new Set();
    for (const r of repeats(joined(pieces))) {
      // The leaves the first copy and its space fill, which the fix empties.
      let start = 0;
      const emptied = pieces.filter((p) => {
        const s = start;
        start += p.holder[p.key].length;
        return start > s && s >= r.at && start <= r.next;
      });
      const left = (list) => list.some((n) => !gone.has(n) && !emptied.some((p) => p.holder === n));
      if (emptied.some((p) => !p.list || !left(p.list))) continue;
      splice(pieces, r.at, r.next, '');
      splice(pieces, r.at, r.at + r.second.length, r.first);
      for (const p of emptied) gone.add(p.holder);
      done.unshift({ rule: 'repeated-word', path, message: `${r.first} ${r.second} -> ${r.first}` });
    }
    for (const holder of gone) {
      const piece = pieces.find((p) => p.holder === holder);
      piece.list.splice(piece.list.indexOf(holder), 1);
    }
    fixes.push(...done);
  }
  return fixes;
}
