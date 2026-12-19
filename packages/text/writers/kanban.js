// SPDX-License-Identifier: Apache-2.0
// render --format kanban: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc's task lists as an Obsidian Kanban board, the Markdown file the Kanban plugin (and the
// Markdown kanban tools that share its shape) shows as lanes of cards: a kanban-plugin: board front
// matter, then a "## heading" lane for each heading with task items under it (before the next
// heading), each task a "- [ ]" or "- [x]" card, a nested task its own card with its parent's words
// after " ← ", "**Complete**" under a lane whose every task is done, and the plugin's settings
// footer. Tasks above the first heading go in a lane named by the doc's title, else "Tasks". A date
// written YYYY-MM-DD is the card's @{YYYY-MM-DD}, a #word its tag; links and marks are Markdown,
// written by the Markdown writer's inline writer, which escapes the words through escInline, and
// { } < > are escaped as well, so no doc text opens a date, a tag-less tag or HTML. Headings with no
// tasks and every other block are left out: a board shows tasks, not the doc's text. A doc with no
// tasks writes the front matter, a %% notice and the footer. Render-only: the writers-keep tests hold
// the registry's writers to every word, and a board keeps only its tasks.
import { LIST_TYPES, body } from '../blocks-prose.js';
import { itemContent } from '../confluence.js';
import { renderInline } from '../inline.js';
import { asList, isMap, isTagName, nonblank, str } from '../util.js';

const RANKS = { h1: 1, h2: 2, h3: 3 };
const isHeading = (type) => type === 'heading' || Object.hasOwn(RANKS, type);

// Markers for edits after the inline writer: DATE wraps a date, the rest stand for { } >.
// Use an absent private-use character followed by a letter a to e. If all private-use
// characters occur, a high surrogate followed by an ASCII letter cannot occur in well-formed
// text. In Unicode mode the scan counts only *unpaired* high surrogates, never half an emoji.
// In malformed text only one contiguous run per field can contribute to a marker,
// even if the inline writer joins fields. Sum their maxima, not all occurrences.
const DATE = /(?<![\p{N}{-])(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{N}-])/gu;
const TAG = /(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu;
const PREFIX = /([\uD800-\uDBFF])\1*|[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;
const PREFIX_RANGES = [[0xe000, 0xf8ff], [0xf0000, 0xffffd], [0x100000, 0x10fffd], [0xd800, 0xdbff]];

/** The card's five markers, from the first unused prefix, else one more copy than the card holds of its rarest. */
function markersFor(content) {
  const counts = new Map();
  const seen = new Set();
  const stack = [content];
  while (stack.length) {
    const x = stack.pop();
    if (typeof x === 'string') {
      let runs;
      for (const m of x.matchAll(PREFIX)) {
        const cp = m[0].codePointAt(0);
        if (m[1]) {
          runs ??= new Map();
          runs.set(cp, Math.max(runs.get(cp) ?? 0, m[0].length));
        } else counts.set(cp, (counts.get(cp) ?? 0) + 1);
      }
      if (runs) for (const [cp, length] of runs) counts.set(cp, (counts.get(cp) ?? 0) + length);
    } else if (x && typeof x === 'object' && !seen.has(x)) {
      seen.add(x);
      for (const v of Object.values(x)) stack.push(v);
    }
  }
  let best = PREFIX_RANGES[0][0];
  let fewest = Infinity;
  for (const [lo, hi] of PREFIX_RANGES) {
    for (let cp = lo; cp <= hi && fewest > 0; cp++) {
      const n = counts.get(cp) ?? 0;
      if (n < fewest) [best, fewest] = [cp, n];
    }
  }
  const run = String.fromCodePoint(best).repeat(fewest + 1);
  const [open, close, curlyOpen, curlyClose, greater] = ['a', 'b', 'c', 'd', 'e'].map((l) => run + l);
  return { open, close, curlyOpen, curlyClose, greater };
}

/** A tag's name without the / it ends in: a walk back from the end, since /\/+$/ on a long run of / not at the end is quadratic. */
function trimSlashes(name) {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) === 0x2f) end--;
  return name.slice(0, end);
}

/** A text value split into text and tag nodes, a date and each { } > marked for after the inline writer. */
function textNodes(n, value, k) {
  const marked = value
    .replace(DATE, `${k.open}$1${k.close}`)
    .replace(/[{}>]/g, (c) => (c === '{' ? k.curlyOpen : c === '}' ? k.curlyClose : k.greater));
  const out = [];
  let at = 0;
  for (const m of marked.matchAll(TAG)) {
    const name = trimSlashes(m[2]);
    if (!isTagName(name)) continue;
    const start = m.index + m[1].length;
    out.push({ ...n, value: marked.slice(at, start) }, { type: 'tag', name });
    at = start + 1 + name.length;
  }
  out.push({ ...n, value: marked.slice(at) });
  return out.filter((x) => x.type === 'tag' || x.value !== '');
}

// A text run under a code mark is written as a code span, as a code node is: its words stay as they are.
const isCodeRun = (n) => asList(n.marks).some((m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '') === 'code');

/** Inline content with each text node's dates, tags and { } > marked; code, code-marked text and addresses as they are. */
function marked(nodes, k, depth = 0) {
  if (typeof nodes === 'string') return textNodes({ type: 'text' }, nodes, k);
  if (!Array.isArray(nodes) || depth > 64) return nodes;
  return nodes.flatMap((n) => {
    if (typeof n === 'string') return textNodes({ type: 'text' }, n, k);
    if (!isMap(n)) return [n];
    if (n.type === 'text' && typeof n.value === 'string') return isCodeRun(n) ? [n] : textNodes(n, n.value, k);
    // A code node is written as its words, whether in value or in its old children: neither is marked.
    if (n.type === 'code') return [n];
    return Array.isArray(n.children) ? [{ ...n, children: marked(n.children, k, depth + 1) }] : [n];
  });
}

/**
 * Each date marker pair as @{…}: an open marker up to the first close marker after it, in one walk,
 * where a regex would start again from each open marker with no close after it, a square in a long run.
 */
function dates(s, k) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = s.indexOf(k.open, at);
    if (open === -1) break;
    const close = s.indexOf(k.close, open + k.open.length);
    if (close === -1) break;
    out += `${s.slice(at, open)}@{${s.slice(open + k.open.length, close)}}`;
    at = close + k.close.length;
  }
  return out + s.slice(at);
}

/** Inline content as one line of card Markdown: the inline writer's escapes, then dates, { } and >. */
function cardText(content) {
  const k = markersFor(content);
  return dates(renderInline(marked(content, k), true, { oneLine: true, lineStart: true }), k)
    .replaceAll(k.curlyOpen, '\\{')
    .replaceAll(k.curlyClose, '\\}')
    .replaceAll(k.greater, '\\>');
}

/** The cards of a list and the lists under its items: each task item a card, its parent item's words after ←. */
function cardsOf(list, parent, out, depth = 0) {
  if (depth > 32) return;
  const task = list.task === true;
  for (const item of asList(list.items)) {
    const words = cardText(itemContent(item));
    if (task && words !== '') out.push({ done: isMap(item) && item.checked === true, text: parent ? `${words} ← ${parent}` : words });
    for (const child of isMap(item) ? asList(item.children) : []) {
      if (isMap(child) && LIST_TYPES.includes(str(child.type))) cardsOf(child, words || parent, out, depth + 1);
    }
  }
}

/** The doc as an Obsidian Kanban board's Markdown. */
function toKanban(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const title = isMap(doc) ? nonblank(doc.title) : '';
  const lanes = [];
  let lane = { title: cardText(title) || 'Tasks', cards: [] };
  lanes.push(lane);
  for (const b of all) {
    if (!isMap(b)) continue;
    const type = str(b.type);
    if (isHeading(type)) {
      const words = cardText(body(b));
      if (words !== '') lanes.push((lane = { title: words, cards: [] }));
    } else if (LIST_TYPES.includes(type)) cardsOf(b, '', lane.cards);
  }
  const out = ['---', '', 'kanban-plugin: board', '', '---', ''];
  const shown = lanes.filter((l) => l.cards.length > 0);
  for (const l of shown) {
    out.push(`## ${l.title}`, '');
    if (l.cards.every((c) => c.done)) out.push('**Complete**');
    for (const c of l.cards) out.push(`- [${c.done ? 'x' : ' '}] ${c.text}`);
    out.push('', '');
  }
  if (shown.length === 0) out.push('%% No task items in this doc: a board shows a doc\'s task lists, as lanes under their headings. %%', '', '');
  out.push('', '%% kanban:settings', '```', '{"kanban-plugin":"board"}', '```', '%%');
  return `${out.join('\n')}\n`;
}

export const writer = {
  order: 232,
  format: {
    // For Obsidian's Kanban plugin: the doc's tasks as a board, not its whole text.
    name: 'kanban', writer: '@portable-doc/text toKanban', about: "an Obsidian Kanban board of the doc's task lists: a lane for each heading with tasks, a card for each task", key: 'markdown', ending: 'md', mcp: true, options: [], flags: [],
    write: (doc) => toKanban(doc),
  },
};
