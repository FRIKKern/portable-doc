// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff --outline` and the MCP diff tool's outline view: two docs' sections compared, not their blocks.
// Headings pair by id, then by diff's block match (./diff-match.js), then by the closest text; each section's words
// are counted over the cut `section` makes (./move-section-core.js). Nothing Node-only.

import { levelOf } from './block-walk.js';
import { distance } from './closest.js';
import { inOrder, matchBlocks } from './diff-match.js';
import { stats } from './doc-stats.js';
import { heads } from './move-section-core.js';
import { shown } from './words.js';

// The closest-text pass looks at most this many leftover pairs, each title cut at MAX_TITLE characters.
const MAX_TEXT_PAIRS = 10_000;
const MAX_TITLE = 200;
/** The SGR color of each status's outline line: unchanged sections dim. */
export const OUTLINE_SGR = { added: 32, removed: 31, moved: 36, retitled: 33, same: 2 };
const SIGN = { added: '+', removed: '-', moved: '>', retitled: '~', same: '=' };

/** Each top-level heading with its section's words: { at, text, rank, words }, `rank` its heading level. */
function sections(blocks) {
  const hs = heads(blocks).map((h) => ({ at: h.at, text: h.text, rank: levelOf(blocks[h.at]) }));
  const open = [];
  const ends = hs.map(() => blocks.length);
  hs.forEach((h, i) => {
    while (open.length && hs[open.at(-1)].rank >= h.rank) ends[open.pop()] = h.at;
    open.push(i);
  });
  return hs.map((h, i) => ({ ...h, words: stats(blocks.slice(h.at, ends[i])).words }));
}

/** Pairs [i, j] of old and new sections: diff's block match on the headings (ids first), then the closest text. */
function pairSections(blocks, olds, news) {
  const pairs = matchBlocks(olds.map((h) => blocks[0][h.at]), news.map((h) => blocks[1][h.at]));
  const [usedA, usedB] = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))];
  const leftA = olds.map((_, i) => i).filter((i) => !usedA.has(i));
  const leftB = news.map((_, j) => j).filter((j) => !usedB.has(j));
  if (leftA.length * leftB.length > MAX_TEXT_PAIRS) return pairs;
  const title = (h) => h.text.toLowerCase().slice(0, MAX_TITLE);
  for (const j of leftB) {
    let best = null;
    for (const i of leftA) {
      if (usedA.has(i)) continue;
      const [x, y] = [title(olds[i]), title(news[j])];
      const d = distance(x, y);
      // Close enough: at most half the longer title changed.
      if (2 * d <= Math.max(x.length, y.length) && (best === null || d < best.d)) best = { i, d };
    }
    if (best) pairs.push([best.i, j]), usedA.add(best.i);
  }
  return pairs.sort((p, q) => p[1] - q[1]);
}

/**
 * The outline of docs a and b ({ blocks }): one row per section of b, in b's order, each removed section of a just
 * after the section it followed. Row: { path, status, heading, was, rank, from, to, words: { before, after } };
 * status added, removed, moved, retitled or same; from and to the heading's block index in a and b, or null;
 * was the old heading text when it differs, else null; words null on the side the section is not in.
 */
export function outlineRows(a, b) {
  const blocks = [a.blocks, b.blocks];
  const [olds, news] = blocks.map(sections);
  const pairs = pairSections(blocks, olds, news);
  const keep = inOrder(pairs);
  const oldOf = new Map(pairs.map(([i, j], k) => [j, { i, moved: !keep.has(k) }]));
  const newOf = new Map(pairs.map(([i, j]) => [i, j]));
  const keyed = news.map((h, j) => {
    const m = oldOf.get(j);
    const o = m && olds[m.i];
    const was = o && o.text !== h.text ? o.text : null;
    const status = !m ? 'added' : m.moved ? 'moved' : was !== null ? 'retitled' : 'same';
    return [j, 0, 0, { path: `/blocks/${h.at}`, status, heading: h.text, was, rank: h.rank, from: o ? o.at : null, to: h.at, words: { before: o ? o.words : null, after: h.words } }];
  });
  let after = -1;
  olds.forEach((h, i) => {
    if (newOf.has(i)) after = newOf.get(i);
    else keyed.push([after, 1, i, { path: `/blocks/${h.at}`, status: 'removed', heading: h.text, was: null, rank: h.rank, from: h.at, to: null, words: { before: h.words, after: null } }]);
  });
  keyed.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  return keyed.map((k) => k[3]);
}

/** The counts of the rows that differ, "1 added, 2 moved", or "no section changes". */
export function outlineCounts(rows) {
  const n = (s) => rows.filter((r) => r.status === s).length;
  return ['added', 'removed', 'moved', 'retitled'].filter((s) => n(s)).map((s) => `${n(s)} ${s}`).join(', ') || 'no section changes';
}

export const outlineSame = (rows) => rows.every((r) => r.status === 'same');

// Each row's nesting: how many rows above it are open sections of a higher heading level.
function indents(rows) {
  const open = [];
  return rows.map((r) => {
    while (open.length && open.at(-1) >= r.rank) open.pop();
    open.push(r.rank);
    return open.length - 1;
  });
}

const words = ({ before, after }) => {
  const n = after ?? before;
  if (before === null || after === null || before === after) return `${n} word${n === 1 ? '' : 's'}`;
  return `${before} → ${after} words`;
};

function detail(r, quote, at = (n) => `[${n}]`) {
  const was = r.was === null ? '' : `was ${quote(r.was)}`;
  if (r.status === 'removed') return `: was at ${at(r.from)}`;
  if (r.status === 'moved') return `: moved ${at(r.from)} → ${at(r.to)}${was ? `; ${was}` : ''}`;
  return was ? `: ${was}` : '';
}

/**
 * The outline as terminal lines: `head` and the counts, then one indented line per section, its sign
 * (+ added, - removed, > moved, ~ retitled, = the same), title and words. `paint(status, text)` colors a line.
 */
export function outlineLines(rows, head, paint = (status, text) => text) {
  const d = indents(rows);
  const quote = (t) => `"${shown(t)}"`;
  return [`${head}: ${outlineCounts(rows)}`, ...rows.map((r, k) => paint(r.status, `${'  '.repeat(d[k])}${SIGN[r.status]} ${shown(r.heading)}${detail(r, quote)}  ${words(r.words)}`))];
}

// Every ASCII punctuation mark backslash-escaped, so a title cannot open a link, a mark or a list.
const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/** --markdown: the outline as a nested Markdown list for a pull request, the first line naming the two sides. */
export function outlineMarkdown(rows, names) {
  const d = indents(rows);
  const quote = (t) => `“${mdEscape(shown(t))}”`;
  const line = (r, k) => `${'  '.repeat(d[k])}- ${r.status === 'same' ? '' : `**${r.status}** `}${mdEscape(shown(r.heading))}${detail(r, quote, (n) => `\\[${n}\\]`)} (${words(r.words)})`;
  return [`${mdEscape(names[0])} → ${mdEscape(names[1])}: ${outlineCounts(rows)}`, '', ...rows.map(line)];
}
