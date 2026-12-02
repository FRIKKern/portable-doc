// SPDX-License-Identifier: Apache-2.0
// `history --section`: the commits that changed one section of a doc, newest first. The section is cut as
// the section command cuts it (commands/section.js) in each version, and its heading followed back from
// commit to commit: as diff matches blocks (../diff-match.js) among the top-level headings, else by the
// closest heading text, until a version has no such heading: the commit where the section first appears.

import { toPlainText } from '@portable-doc/text';
import { canon } from './diff-shared.js';
import { matchBlocks } from './diff-match.js';
import { distance } from './shared.js';
import { isHeading } from './block-walk.js';
import { locate } from './commands/section.js';

/** The most commits one --section run reads. */
export const MAX_SECTION_COMMITS = 500;
const SAME_TEXT = 0.5; // a renamed heading keeps at least half its text, by edit distance
const CLIP = 200; // heading text compared, in characters, so a huge heading costs no more than a short one

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
function textOf(block) {
  try {
    return toPlainText([block]).trim();
  } catch {
    return '';
  }
}

/** { from, to } of the section `key` names in `blocks`, { near } when it has none, or null when its headings cannot be read. */
function cut(blocks, key) {
  try {
    return locate(blocks, key);
  } catch {
    return null;
  }
}

/** The index in `older` of the top-level heading that is newer[at], or -1 when older has none. */
export function follow(older, newer, at) {
  const tops = (blocks) => blocks.flatMap((b, i) => (isTop(b) ? [i] : []));
  const [ho, hn] = [tops(older), tops(newer)];
  const pairs = matchBlocks(ho.map((i) => older[i]), hn.map((j) => newer[j]));
  const hit = pairs.find(([, j]) => hn[j] === at);
  if (hit) return ho[hit[0]];
  const taken = new Set(pairs.map(([i]) => i));
  const want = textOf(newer[at]).toLowerCase().slice(0, CLIP);
  let [best, score] = [-1, SAME_TEXT];
  ho.forEach((i, x) => {
    if (taken.has(x)) return;
    const text = textOf(older[i]).toLowerCase().slice(0, CLIP);
    const s = 1 - distance(want, text) / Math.max(want.length, text.length, 1);
    if (s > score || (s === score && best === -1)) [best, score] = [i, s];
  });
  return best;
}

/**
 * The rows of `history --section key`: each commit in `all` (newest first, at most MAX_SECTION_COMMITS read)
 * where the section changed, as { commit, short, date, author, subject, path, heading, words, note }, `heading`
 * its heading's text at that commit. `at(row)` gives a version's { blocks } or { note }; `delta(a, b)` the words
 * added and removed; `keep(row)` whether a changed commit is listed; at most `limit` rows. A version that is not
 * a doc ends the list with a note. Returns { rows, heading }, `heading` the newest heading's text, or { near }
 * (the closest #anchor or id, maybe undefined) when the newest version has no such section.
 */
export function sectionHistory(all, key, { at, delta, keep = () => true, limit = Infinity }) {
  const list = all.slice(0, MAX_SECTION_COMMITS);
  let b = at(list[0]);
  if (b.note) return { rows: [{ ...base(list[0], null), note: `${b.note} at this commit` }] };
  let found = cut(b.blocks, key);
  if (found === null) return { rows: [{ ...base(list[0], null), note: 'a heading that cannot be read at this commit' }] };
  if (found.from === undefined) return { near: found.near };
  const [rows, heading] = [[], textOf(b.blocks[found.from])];
  for (let i = 0; i < list.length && rows.length < limit; i++) {
    const row = base(list[i], textOf(b.blocks[found.from]));
    const a = at(list[i + 1]);
    if (a.note) {
      if (keep(list[i])) rows.push({ ...row, note: `${a.note} at the commit before` });
      break;
    }
    const older = follow(a.blocks, b.blocks, found.from);
    const cutOld = older === -1 ? null : cut(a.blocks, `/blocks/${older}`);
    const was = cutOld?.from === undefined ? null : cutOld;
    const [oldBlocks, newBlocks] = [was ? a.blocks.slice(was.from, was.to) : [], b.blocks.slice(found.from, found.to)];
    if (keep(list[i]) && canon(oldBlocks) !== canon(newBlocks)) rows.push({ ...row, words: delta({ blocks: oldBlocks }, { blocks: newBlocks }) });
    if (!was) break;
    [b, found] = [a, was];
  }
  return { rows, heading };
}

function base(row, heading) {
  const { commit, short, date, author, subject, path } = row;
  return { commit, short, date, author, subject, path, heading, words: null, note: null };
}
