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
import { codeValue, renderInline } from '../inline.js';
import { asList, isMap, isTagName, nonblank, str } from '../util.js';

const RANKS = { h1: 1, h2: 2, h3: 3 };
const isHeading = (type) => type === 'heading' || Object.hasOwn(RANKS, type);

// A doc's own text never holds these: they stand for what is written after the inline writer, so
// its escapes leave them alone. DATE wraps a date, and the rest are { } > to escape. KEPT, then a
// letter a to f, stands for one of these six characters where code holds it as its own.
const [DATE_OPEN, DATE_CLOSE, CURLY_OPEN, CURLY_CLOSE, GREATER, KEPT] = ['\uE000', '\uE001', '\uE002', '\uE003', '\uE004', '\uE005'];
const OWN = /[\uE000-\uE005]/g;
/** Code's own words with each stand-in character as KEPT and a letter, so none is read as a mark. */
const keep = (s) => s.replace(OWN, (c) => `${KEPT}${'abcdef'[c.charCodeAt(0) - 0xe000]}`);
/** Each KEPT and letter back as the character code held. */
const unkeep = (s) => s.replace(/\uE005([a-f])/g, (_, l) => String.fromCharCode(0xe000 + l.charCodeAt(0) - 0x61));
const DATE = /(?<![\p{N}{-])(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{N}-])/gu;
const TAG = /(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu;

/** A tag's name without the / it ends in: a walk back from the end, since /\/+$/ on a long run of / not at the end is quadratic. */
function trimSlashes(name) {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) === 0x2f) end--;
  return name.slice(0, end);
}

/** A text value split into text and tag nodes, a date and each { } > marked for after the inline writer. */
function textNodes(n, value) {
  const marked = value
    .replace(OWN, '')
    .replace(DATE, `${DATE_OPEN}$1${DATE_CLOSE}`)
    .replace(/[{}>]/g, (c) => (c === '{' ? CURLY_OPEN : c === '}' ? CURLY_CLOSE : GREATER));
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

/** A link mark with its address's stand-ins kept, under attrs or on the mark, as the inline writer reads it. */
function keepHref(m) {
  if (!isMap(m) || str(m.type) !== 'link') return m;
  const out = typeof m.href === 'string' ? { ...m, href: keep(m.href) } : m;
  return isMap(m.attrs) && typeof m.attrs.href === 'string' ? { ...out, attrs: { ...m.attrs, href: keep(m.attrs.href) } } : out;
}

/** Inline content with each text node's dates, tags and { } > marked; code, code-marked text and addresses as they are, their stand-ins kept. */
function marked(nodes, depth = 0) {
  if (typeof nodes === 'string') return textNodes({ type: 'text' }, nodes);
  if (!Array.isArray(nodes) || depth > 64) return nodes;
  return nodes.flatMap((n) => {
    if (typeof n === 'string') return textNodes({ type: 'text' }, n);
    if (!isMap(n)) return [n];
    if (n.type === 'text' && typeof n.value === 'string') {
      const own = { ...n, marks: asList(n.marks).map(keepHref) };
      return isCodeRun(n) ? [{ ...own, value: keep(n.value) }] : textNodes(own, n.value);
    }
    if (n.type === 'code') return [{ ...n, value: keep(codeValue(n)) }];
    const linked = n.type === 'link' && typeof n.href === 'string' ? { ...n, href: keep(n.href) } : n;
    return Array.isArray(n.children) ? [{ ...linked, children: marked(n.children, depth + 1) }] : [linked];
  });
}

/**
 * Each date mark pair as @{…}: a DATE_OPEN up to the first DATE_CLOSE after it, as
 * /\uE000([^\uE001]*)\uE001/g reads them, in one walk. That regex starts again from each DATE_OPEN a
 * code span or an address holds with no DATE_CLOSE after it, quadratic in a long run of them.
 */
function dates(s) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = s.indexOf(DATE_OPEN, at);
    if (open === -1) break;
    const close = s.indexOf(DATE_CLOSE, open + 1);
    if (close === -1) break;
    out += `${s.slice(at, open)}@{${s.slice(open + 1, close)}}`;
    at = close + 1;
  }
  return out + s.slice(at);
}

/** Inline content as one line of card Markdown: the inline writer's escapes, then dates, { } and >. */
const cardText = (content) =>
  unkeep(
    dates(renderInline(marked(content), true, { oneLine: true, lineStart: true }))
      .replace(/\uE002/g, '\\{')
      .replace(/\uE003/g, '\\}')
      .replace(/\uE004/g, '\\>'),
  );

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
