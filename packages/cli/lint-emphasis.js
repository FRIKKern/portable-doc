// SPDX-License-Identifier: Apache-2.0
// lint's emphasis-overuse rule: bold that has stopped meaning anything. A paragraph of at least 12 words
// with more than lint.maxShare of them in bold or strong marks, or more than three paragraphs in a row
// that open in bold, a label ending in a colon ("Note:") aside. Italic is not counted, and only paragraphs
// are read, so headings, table cells and callout titles are exempt. Off until portable-doc.json sets
// lint.maxShare. No file or process access, as lint-core.js has none.

import { MAX_DEPTH } from '@portable-doc/validate';
import { wordCount } from './doc-stats.js';

/** The lint.maxShare a team starts with: a third of a paragraph's words, and a little. */
export const EMPHASIS_SHARE = 0.34;
/** The range lint.maxShare takes. */
export const SHARE_RANGE = [0.1, 0.9];
/** The fewest words a paragraph holds before its share of bold counts. */
export const EMPHASIS_MIN_WORDS = 12;
/** How many paragraphs in a row may open in bold before the run is named. */
export const BOLD_RUN = 3;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const BOLD = new Set(['bold', 'strong']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : '');
const kidsOf = (n) => (Array.isArray(n.children) ? n.children : Array.isArray(n.content) ? n.content : []);
const inlineOf = (b) => (Array.isArray(b.content) ? b.content : typeof b.text === 'string' ? [b.text] : Array.isArray(b.text) ? b.text : []);

// Paragraph `b`'s words as runs in reading order, [{ text, bold }]: a bold or strong node or mark bolds all under it.
function runsOf(b) {
  const out = [];
  const walk = (nodes, bold, depth) => {
    if (depth >= MAX_DEPTH) return;
    for (const n of nodes) {
      if (typeof n === 'string') out.push({ text: n, bold });
      if (!isMap(n)) continue;
      const own = bold || BOLD.has(n.type) || (Array.isArray(n.marks) && n.marks.some((m) => BOLD.has(markName(m))));
      if (typeof n.value === 'string') out.push({ text: n.value, bold: own });
      else if (typeof n.text === 'string') out.push({ text: n.text, bold: own });
      walk(kidsOf(n), own, depth + 1);
    }
  };
  walk(inlineOf(b), false, 0);
  return out.filter((r) => r.text !== '');
}

// Do `runs` open in bold that is not a label: the first words bold, and neither they nor the words after them start with a colon's label.
function opensBold(runs) {
  const first = runs.findIndex((r) => r.text.trim() !== '');
  if (first === -1 || !runs[first].bold) return false;
  let end = first;
  while (end < runs.length && runs[end].bold) end++;
  const lead = runs.slice(first, end).map((r) => r.text).join('').trim();
  const after = runs.slice(end).map((r) => r.text).join('').trimStart();
  return !lead.endsWith(':') && !after.startsWith(':');
}

const percent = (share) => `${Math.round(share * 100)}%`;
// A path's parent and its index there; NaN for a block held under a name, not in a list.
const parentOf = (path) => path.slice(0, path.lastIndexOf('/'));
const indexOf = (path) => Number(path.slice(path.lastIndexOf('/') + 1));

/**
 * emphasis-overuse: each paragraph under `byPath` (path to block, in document order) of at least 12 words with
 * more than `maxShare` of them bold, and each run of more than three paragraphs in a row opening in bold, named at
 * its first; none when `maxShare` is unset. `show` makes a path safe to put in a message.
 */
export function emphasisProblems(byPath, maxShare, show = String) {
  if (typeof maxShare !== 'number') return [];
  const found = [];
  const runs = new Map();
  let order = 0;
  for (const [path, b] of byPath) {
    order++;
    const parent = parentOf(path);
    if (b.type !== 'paragraph') {
      runs.delete(parent);
      continue;
    }
    const words = runsOf(b);
    const total = wordCount(words.map((r) => r.text).join(''));
    const bold = Math.min(total, words.filter((r) => r.bold).reduce((n, r) => n + wordCount(r.text), 0));
    if (total >= EMPHASIS_MIN_WORDS && bold / total > maxShare) {
      found.push({ order, problem: { rule: 'emphasis-overuse', path, message: `${bold} of the paragraph's ${total} words are bold (${percent(bold / total)}), more than ${percent(maxShare)}; when everything is bold nothing stands out: keep bold for the words a reader must not miss` } });
    }
    if (!opensBold(words)) {
      runs.delete(parent);
      continue;
    }
    const run = runs.get(parent);
    if (run && run.last === indexOf(path) - 1) {
      run.last++;
      run.count++;
      run.end = path;
    } else {
      const fresh = { order, start: path, end: path, last: indexOf(path), count: 1 };
      runs.set(parent, fresh);
      found.push({ order, run: fresh });
    }
  }
  return found
    .filter((f) => f.problem || f.run.count > BOLD_RUN)
    .sort((x, y) => x.order - y.order)
    .map((f) => f.problem ?? { rule: 'emphasis-overuse', path: f.run.start, message: `${f.run.count} paragraphs in a row open in bold, to ${show(f.run.end)}, so the bold no longer marks what matters; keep it for one or two, or make them headings or a list` });
}
