// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff --outline` and MCP diff's outline view: two docs compared by their sections only,
// each marked added, removed, moved, retitled or unchanged, with its words before and after.
// Pure: no I/O. Sections are cut as `section` cuts them; words are counted as `section --list` counts them.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { inOrder, matchBlocks } from './diff-match.js';
import { blockId, canon, isMap } from './diff-shared.js';
import { stats } from './doc-stats.js';

/** Word-bag comparisons the closest-text match may spend before it stops; sections left show as removed and added. */
const MAX_WORK = 2_000_000;
const SIMILAR = 0.5;
const SIGN = { added: '+', removed: '-', moved: '>', retitled: '~', unchanged: ' ' };
const OUTLINE_KINDS = ['added', 'removed', 'moved', 'retitled', 'unchanged'];

const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** Each top-level heading's section: the heading and the blocks after it up to the next heading as high. */
function sectionsOf(blocks) {
  const out = [];
  const open = [];
  const counters = [];
  const close = (s, to) => Object.assign(s, { to });
  blocks.forEach((b, at) => {
    if (!isTop(b)) return;
    const level = levelOf(b);
    while (open.length && open.at(-1).level >= level) close(open.pop(), at);
    const depth = open.length;
    counters.length = depth + 1;
    counters[depth] = (counters[depth] ?? 0) + 1;
    const s = { at, level, depth, parent: open.at(-1)?.k ?? null, k: out.length, id: blockId(b), heading: toPlainText([b]).trim(), number: counters.join('.') };
    out.push(s);
    open.push(s);
  });
  for (const s of open) close(s, blocks.length);
  for (const s of out) {
    const cut = blocks.slice(s.at, s.to);
    Object.assign(s, { words: stats(cut).words, text: toPlainText(cut) });
  }
  return out;
}

function bag(text) {
  const words = new Map();
  let total = 0;
  for (const w of text.toLowerCase().split(/\s+/)) if (w) words.set(w, (words.get(w) ?? 0) + 1), total++;
  return { words, total };
}

/** Old section index → new: by heading id, then by diff's block match on the heading, then by the closest section text. */
function pairSections(a, b, olds, news) {
  const there = new Map();
  const back = new Map();
  const link = (i, j) => (there.set(i, j), back.set(j, i));
  const byId = new Map();
  for (const s of news) if (s.id !== null && !byId.has(s.id)) byId.set(s.id, s.k);
  for (const s of olds) if (s.id !== null && byId.has(s.id) && !back.has(byId.get(s.id))) link(s.k, byId.get(s.id));
  const [oldAt, newAt] = [olds, news].map((list) => new Map(list.map((s) => [s.at, s.k])));
  for (const [x, y] of matchBlocks(a, b)) {
    const [i, j] = [oldAt.get(x), newAt.get(y)];
    if (i !== undefined && j !== undefined && !there.has(i) && !back.has(j)) link(i, j);
  }
  const left = news.filter((s) => !back.has(s.k)).map((s) => ({ k: s.k, ...bag(s.text) }));
  let work = 0;
  for (const s of olds) {
    if (there.has(s.k) || work > MAX_WORK) continue;
    const mine = bag(s.text);
    let best = null;
    for (const n of left) {
      if (back.has(n.k) || mine.total + n.total === 0) continue;
      const [small, large] = mine.words.size <= n.words.size ? [mine.words, n.words] : [n.words, mine.words];
      work += small.size + 1;
      let common = 0;
      for (const [w, c] of small) common += Math.min(c, large.get(w) ?? 0);
      const score = (2 * common) / (mine.total + n.total);
      if (score >= SIMILAR && (best === null || score > best.score)) best = { k: n.k, score };
    }
    if (best) link(s.k, best.k);
  }
  return { there, back };
}

const side = (s) => ({ path: `/blocks/${s.at}`, number: s.number, heading: s.heading });

/**
 * The outline of docs a and b ({ blocks, rest }): { same, rows, depths }. rows, in the new doc's order with each removed
 * section where it was: { path, status, from, to, words: { before, after } }; from and to are { path, number, heading }
 * or null, words null for a side without the section. depths: each row's nesting under its doc's headings.
 */
export function outlineOf(a, b) {
  const [olds, news] = [sectionsOf(a.blocks), sectionsOf(b.blocks)];
  const { there, back } = pairSections(a.blocks, b.blocks, olds, news);
  const pairs = [...back].map(([j, i]) => [i, j]).sort((p, q) => p[1] - q[1]);
  const keep = inOrder(pairs);
  const moved = new Set(pairs.filter(([i, j], k) => !keep.has(k) || there.get(olds[i].parent) !== (news[j].parent ?? undefined)).map(([, j]) => j));
  const row = (o, n) => {
    const status = !o ? 'added' : !n ? 'removed' : moved.has(n.k) ? 'moved' : o.heading !== n.heading ? 'retitled' : 'unchanged';
    return { path: `/blocks/${(n ?? o).at}`, status, from: o ? side(o) : null, to: n ? side(n) : null, words: { before: o ? o.words : null, after: n ? n.words : null } };
  };
  // Each removed section goes after the new place of the section before it in the old doc.
  const gone = new Map();
  let last = -1;
  for (const o of olds) {
    if (there.has(o.k)) last = there.get(o.k);
    else gone.set(last, [...(gone.get(last) ?? []), o]);
  }
  const rows = [];
  const depths = [];
  const put = (o, n) => (rows.push(row(o, n)), depths.push((n ?? o).depth));
  for (const o of gone.get(-1) ?? []) put(o, null);
  for (const n of news) {
    put(back.has(n.k) ? olds[back.get(n.k)] : null, n);
    for (const o of gone.get(n.k) ?? []) put(o, null);
  }
  return { same: canon({ ...a.rest, blocks: a.blocks }) === canon({ ...b.rest, blocks: b.blocks }), rows, depths };
}

/** "1 added, 2 moved, 3 unchanged": the non-zero counts of each status, or "no sections". */
export function outlineCounts(rows) {
  return OUTLINE_KINDS.map((k) => [k, rows.filter((r) => r.status === k).length]).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ') || 'no sections';
}

const words = (w) => (w.before === null ? w.after : w.after === null ? w.before : w.before === w.after ? w.after : `${w.before} → ${w.after}`);
const plural = (w) => {
  const n = words(w);
  return `${n} word${n === 1 ? '' : 's'}`;
};
// What a moved or retitled section was: its old number and, when it changed, its old heading.
function was(r, esc) {
  if (r.status === 'moved') return ` (was ${esc(r.from.number)}${r.from.heading === r.to.heading ? '' : ` ${esc(JSON.stringify(r.from.heading))}`})`;
  if (r.status === 'removed') return ` (was ${esc(r.from.number)})`;
  return r.status === 'retitled' ? ` (was ${esc(JSON.stringify(r.from.heading))})` : '';
}
// A section's number in the new doc and its heading; a removed one has no number there.
const label = (r, esc) => (r.to ? esc(`${r.to.number} ${r.to.heading}`) : esc(r.from.heading));

/**
 * The outline as terminal lines: a sign (+ - > ~, a space when unchanged), the section indented by depth, its number and
 * heading, what it was, and its words. `paint(status, text)` colors a line; `shown` escapes doc text.
 */
export function outlineLines({ rows, depths }, shown, paint = (status, text) => text) {
  return rows.map((r, k) => paint(r.status, `${SIGN[r.status]} ${'  '.repeat(depths[k])}${label(r, shown)}${was(r, shown)}  ${plural(r.words)}`));
}

/** The outline as a nested Markdown list, each change's status in bold; `esc` escapes doc text for Markdown. */
export function outlineMarkdown({ rows, depths }, esc) {
  let prev = -1;
  return rows.map((r, k) => {
    const depth = Math.min(depths[k], prev + 1);
    prev = depth;
    return `${'  '.repeat(depth)}- ${r.status === 'unchanged' ? '' : `**${r.status}** `}${label(r, esc)}${was(r, esc)} (${plural(r.words)})`;
  });
}
