// SPDX-License-Identifier: Apache-2.0
// `portable-doc diff --outline`: two docs' sections compared, not their blocks. Each top-level heading is
// matched by id, else by diff's block match (./diff-match.js), else by the closest text, and marked added,
// removed, moved or retitled, with its section's words before and after, cut as `section` cuts it.
// commands/diff.js prints it for two docs, ./diff-folders.js for each pair of two folders, MCP diff as view outline.

import { levelOf } from './block-walk.js';
import { distance } from './closest.js';
import { stats } from './doc-stats.js';
import { inOrder, matchBlocks } from './diff-match.js';
import { heads } from './move-section-core.js';
import { jsonText } from './shared.js';
import { clip, shown } from './words.js';

// Edit-distance cells the closest-text step may spend; past it, headings left over show as added and removed.
const MAX_TEXT_WORK = 5_000_000;
const STATUSES = ['added', 'removed', 'moved', 'retitled', 'unchanged'];
const SIGN = { added: '+', removed: '-', moved: '>', retitled: '~', unchanged: ' ' };
// Colors as diff's: unchanged sections dim.
const SGR = { added: 32, removed: 31, moved: 36, retitled: 33, unchanged: 2 };
const mdEscape = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/**
 * Each top-level heading of `blocks`: { at, id, text, chars, depth, words }. A section runs to the next
 * top-level heading of its level or above, as section's locate cuts it; depth counts the headings it sits under.
 */
function sectionsOf(blocks) {
  const list = heads(blocks).map((h) => ({ ...h, chars: Array.from(h.text).length, level: levelOf(blocks[h.at]), end: blocks.length }));
  const open = [];
  for (const s of list) {
    while (open.length && open.at(-1).level >= s.level) open.pop().end = s.at;
    s.depth = open.length;
    open.push(s);
  }
  for (const s of list) s.words = stats(blocks.slice(s.at, s.end)).words;
  return list;
}

// Headings this close are one heading retitled: at most 2 edits, and at most a quarter of the longer text.
const near = (s, t) => Math.min(2, Math.floor(Math.max(s.chars, t.chars) / 4));

/** Old section index → new section index: by id, then diff's block match on the headings, then the closest text. */
function matchSections(a, b, A, B) {
  const pairs = new Map();
  const used = new Set();
  const pair = (i, j) => void (pairs.set(i, j), used.add(j));
  const byId = new Map();
  B.forEach((t, j) => void (t.id !== null && !byId.has(t.id) && byId.set(t.id, j)));
  A.forEach((s, i) => {
    const j = s.id === null ? undefined : byId.get(s.id);
    if (j !== undefined && !used.has(j)) pair(i, j);
  });
  const [atA, atB] = [new Map(A.map((s, i) => [s.at, i])), new Map(B.map((t, j) => [t.at, j]))];
  for (const [x, y] of matchBlocks(a.blocks, b.blocks)) {
    const [i, j] = [atA.get(x), atB.get(y)];
    if (i !== undefined && j !== undefined && !pairs.has(i) && !used.has(j)) pair(i, j);
  }
  let work = 0;
  A.forEach((s, i) => {
    if (pairs.has(i)) return;
    let best = -1;
    let bestDistance = Infinity;
    B.forEach((t, j) => {
      // Two different ids are two sections, however alike their text.
      if (used.has(j) || (s.id !== null && t.id !== null) || Math.abs(s.chars - t.chars) > near(s, t) || work > MAX_TEXT_WORK) return;
      work += s.chars * t.chars;
      const d = distance(s.text.toLowerCase(), t.text.toLowerCase());
      if (d <= near(s, t) && d < bestDistance) [best, bestDistance] = [j, d];
    });
    if (best >= 0) pair(i, best);
  });
  return pairs;
}

/**
 * The outline of doc b against doc a ({ blocks }): one row per section in b's order, each removed one after the
 * section it followed in a. Row: { path, status, title: { before, after }, from, to, depth, words: { before, after } };
 * from and to are the heading's block index in a and b (null on the side without it), path its JSON pointer.
 */
export function outlineRows(a, b) {
  const [A, B] = [sectionsOf(a.blocks), sectionsOf(b.blocks)];
  const pairs = matchSections(a, b, A, B);
  const byJ = [...pairs].sort((p, q) => p[1] - q[1]);
  const keep = inOrder(byJ);
  const oldOf = new Map(byJ.map(([i, j], k) => [j, { s: A[i], moved: !keep.has(k) }]));
  // The removed sections after each new one (key -1: before the first), where they stood in a.
  const removed = new Map();
  let last = -1;
  A.forEach((s, i) => {
    if (pairs.has(i)) last = pairs.get(i);
    else if (removed.has(last)) removed.get(last).push(s);
    else removed.set(last, [s]);
  });
  const row = (status, old, now) => ({
    path: `/blocks/${(now ?? old).at}`,
    status,
    title: { before: old?.text ?? null, after: now?.text ?? null },
    from: old?.at ?? null,
    to: now?.at ?? null,
    depth: (now ?? old).depth,
    words: { before: old?.words ?? null, after: now?.words ?? null },
  });
  const rows = (removed.get(-1) ?? []).map((s) => row('removed', s, null));
  B.forEach((t, j) => {
    const old = oldOf.get(j);
    rows.push(row(!old ? 'added' : old.moved ? 'moved' : old.s.text !== t.text ? 'retitled' : 'unchanged', old?.s ?? null, t));
    for (const s of removed.get(j) ?? []) rows.push(row('removed', s, null));
  });
  // A removed section shown among the new ones nests at most one below the row above it.
  rows.forEach((r, k) => void (r.depth = Math.min(r.depth, k ? rows[k - 1].depth + 1 : 0)));
  return rows;
}

/** Whether the two docs have the same sections: none added, removed, moved or retitled. */
export const outlineSame = (rows) => rows.every((r) => r.status === 'unchanged');

/** "1 added, 0 removed, 2 moved, 0 retitled, 3 unchanged". */
export const outlineCounts = (rows) => STATUSES.map((s) => `${rows.filter((r) => r.status === s).length} ${s}`).join(', ');

// What follows a section's title: where a moved one was, a retitled one's old title, its words.
function notes(r, esc) {
  const out = [];
  if (r.status === 'moved') out.push(`moved from [${r.from}]`);
  if (r.title.before !== null && r.title.after !== null && r.title.before !== r.title.after) out.push(`was "${esc(shown(clip(r.title.before)))}"`);
  const { before, after } = r.words;
  out.push(before === null ? `${after} words` : after === null ? `${before} words` : `${before} → ${after} words`);
  return out.join('; ');
}

const titleOf = (r) => shown(clip(r.title.after ?? r.title.before));

/** One terminal line per row, indented by depth; `paint(code, text)` colors each, unchanged ones dim. */
export const outlineLines = (rows, paint = (code, text) => text) => rows.map((r) => paint(SGR[r.status], `${SIGN[r.status]} ${'  '.repeat(r.depth)}${titleOf(r)}  (${notes(r, (s) => s)})`));

/** One Markdown list item per row, nested by depth, its status in bold unless unchanged. */
export const outlineMarkdown = (rows) =>
  rows.map((r) => `${'  '.repeat(r.depth)}- ${r.status === 'unchanged' ? '' : `**${r.status}** `}${mdEscape(titleOf(r))} (${notes(r, mdEscape)})`);

/** diff --outline for two docs: the rows as JSON, a Markdown list or terminal lines. Returns the exit code. */
export function printOutline(rows, names, opts, io, paint) {
  const code = outlineSame(rows) ? 0 : 1;
  if (opts.json) return io.stdout(jsonText(rows)), code;
  const lines = opts.markdown
    ? [`${mdEscape(names[0])} → ${mdEscape(names[1])}: ${outlineCounts(rows)}`, ...(rows.length ? [''] : []), ...outlineMarkdown(rows)]
    : [`${names[0]} → ${names[1]}: ${outlineCounts(rows)}`, ...outlineLines(rows, paint)];
  io.stdout(`${lines.join('\n')}\n`);
  return code;
}

/**
 * diff --outline for two folders, from compareSets' result: each doc added, removed or moved, and each
 * changed doc whose sections differ, with its outline. --json gives [{ path, kind, to?, sections }].
 */
export function printFoldersOutline({ errors, diffs, lines }, names, opts, io, paint) {
  if (errors.length) io.stderr(errors.map((e) => `${e.file}: ${e.message}\n`).join(''));
  const docs = [];
  for (const l of lines) {
    const d = diffs.get(l.rel);
    const sections = d ? outlineRows(d.a, d.b) : [];
    if (l.kind === 'changed' && outlineSame(sections)) continue;
    docs.push({ path: l.rel, kind: l.kind, ...(l.to === undefined ? {} : { to: l.to }), sections });
  }
  const code = errors.length ? 2 : docs.length ? 1 : 0;
  if (opts.json) return io.stdout(jsonText(docs)), code;
  const esc = opts.markdown ? mdEscape : (s) => s;
  const head = (doc) => `${esc(shown(doc.path))}${doc.to === undefined ? '' : ` → ${esc(shown(doc.to))}`}${doc.sections.length ? `: ${outlineCounts(doc.sections)}` : ''}`;
  const out = [`${esc(names[0])} → ${esc(names[1])}: ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'} with section changes`];
  for (const doc of docs) {
    out.push(opts.markdown ? `- **${doc.kind}** ${head(doc)}` : `${SIGN[doc.kind] ?? '~'} ${head(doc)}`);
    for (const x of opts.markdown ? outlineMarkdown(doc.sections) : outlineLines(doc.sections, paint)) out.push(`  ${x}`);
  }
  io.stdout(`${out.join('\n')}\n`);
  return code;
}
