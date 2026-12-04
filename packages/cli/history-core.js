// SPDX-License-Identifier: Apache-2.0
// What history counts between two versions of a doc, shared by `portable-doc history` (versions
// from git) and the MCP history tool (versions it is sent): the words added and removed and the
// top-level blocks added, removed, moved and changed, blocks matched as diff matches them
// (./diff-match.js), and one heading's section followed back through the versions.

import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { asDoc, cellBudget, diffDocs, wordDiff } from './diff-core.js';
import { matchBlocks } from './diff-match.js';
import { canon } from './diff-shared.js';
import { distance } from './shared.js';
import { isHeading, levelOf } from './commands/outline.js';
import { locate } from './commands/section.js';

/** A parsed JSON value as { blocks, rest }, or { note } when it is too deep or not a doc. */
export function versionOf(value) {
  if (walkDepth(value) > MAX_VALUE_DEPTH) return { note: `nested deeper than ${MAX_VALUE_DEPTH} levels` };
  return asDoc(value) ?? { note: 'not a doc' };
}

const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;
// A block the text writer cannot read (not a block at all) has no words.
function textOf(block) {
  try {
    return toPlainText([block]);
  } catch {
    return '';
  }
}

/** Words added and removed from doc a to doc b: matched blocks by a word diff of their plain text, the rest whole. */
export function wordDelta(a, b, budget = cellBudget()) {
  const words = { added: 0, removed: 0 };
  const pairs = matchBlocks(a.blocks, b.blocks);
  for (const [i, j] of pairs) {
    for (const { op, text } of wordDiff(textOf(a.blocks[i]), textOf(b.blocks[j]), budget)) {
      if (op === '+') words.added += wordCount(text);
      if (op === '-') words.removed += wordCount(text);
    }
  }
  const [inA, inB] = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))];
  a.blocks.forEach((blk, i) => inA.has(i) || (words.removed += wordCount(textOf(blk))));
  b.blocks.forEach((blk, j) => inB.has(j) || (words.added += wordCount(textOf(blk))));
  return words;
}

/**
 * { words, blocks, note } of version b against version a (each { blocks, rest } or { note }), a note naming the `unit` (commit, version).
 * `budget` caps the word-diff cells; the MCP tool shares one across all the versions of a call, so past it a block counts whole.
 */
export function measurePair(a, b, unit, budget = cellBudget()) {
  const out = { words: null, blocks: null, note: null };
  if (b.note) return { ...out, note: `${b.note} at this ${unit}` };
  if (a.note) return { ...out, note: `${a.note} at the ${unit} before` };
  const { added, removed, moved, changed } = diffDocs(a, b, budget).summary;
  return { ...out, words: wordDelta(a, b, budget), blocks: { added, removed, moved, changed } };
}

const headText = (b) => textOf(b).trim();
const isTop = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);

/** How alike two heading texts are, 0 to 1, by edit distance on the first 200 characters, case ignored. */
function alike(x, y) {
  const [a, b] = [x.slice(0, 200).toLowerCase(), y.slice(0, 200).toLowerCase()];
  return Math.max(a.length, b.length) === 0 ? 1 : 1 - distance(a, b) / Math.max(a.length, b.length);
}

/**
 * The index of the top-level heading in doc a that is the heading at `at` in doc b, or -1: the same id,
 * else the block diff pairs with it, else the most alike heading text of the same level (at least half
 * alike) among a's headings diff pairs with no other block of b.
 */
function followHeading(a, b, at) {
  const head = b.blocks[at];
  if (typeof head.id === 'string' && head.id !== '') {
    const i = a.blocks.findIndex((x) => isTop(x) && x.id === head.id);
    if (i !== -1) return i;
  }
  const pairs = matchBlocks(a.blocks, b.blocks);
  const paired = pairs.find(([, j]) => j === at);
  if (paired && isTop(a.blocks[paired[0]])) return paired[0];
  const taken = new Set(pairs.filter(([, j]) => j !== at).map(([i]) => i));
  let [best, score] = [-1, 0];
  a.blocks.forEach((x, i) => {
    if (taken.has(i) || !isTop(x) || levelOf(x) !== levelOf(head)) return;
    const s = alike(headText(x), headText(head));
    if (s >= 0.5 && s > score) [best, score] = [i, s];
  });
  return best;
}

const cut = (blocks, from) => blocks.slice(from, locate(blocks, `/blocks/${from}`).to);

/**
 * The versions (newest first, each { row, doc }, docs only) that changed the section `key` names in the
 * newest one: { ...row, heading, words } each, the last where the section first appears. With `capped`
 * the oldest version is only the one before, so it gives no row and { capped: true } says so.
 * { rows, capped } or { near } when the newest doc has no such section. `budget`, when given, is the
 * word-diff budget all the rows share; without it each row gets its own.
 */
export function sectionRows(versions, key, capped = false, budget = undefined) {
  if (versions.length === 0) return { rows: [], capped: false };
  const found = locate(versions[0].doc.blocks, key);
  if (found.from === undefined) return { near: found.near ?? null };
  const rows = [];
  let at = found.from;
  for (let k = 0; k < versions.length; k++) {
    const b = versions[k].doc;
    if (k === versions.length - 1 && capped) return { rows, capped: true };
    const older = versions[k + 1]?.doc ?? { blocks: [] };
    const was = older.blocks.length ? followHeading(older, b, at) : -1;
    const [sa, sb] = [was === -1 ? [] : cut(older.blocks, was), cut(b.blocks, at)];
    const { row } = versions[k];
    if (canon(sa) !== canon(sb)) rows.push({ ...row, heading: headText(b.blocks[at]), words: wordDelta({ blocks: sa }, { blocks: sb }, budget) });
    if (was === -1) break;
    at = was;
  }
  return { rows, capped: false };
}
