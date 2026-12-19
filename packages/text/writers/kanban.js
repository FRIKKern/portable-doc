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
import { LIST_TYPES, bodyOf } from '../blocks-prose.js';
import { itemContent } from '../confluence.js';
import { renderInline } from '../inline.js';
import { asList, isMap, isTagName, nonblank, str } from '../util.js';

const RANKS = { h1: 1, h2: 2, h3: 3 };
const isHeading = (type) => type === 'heading' || Object.hasOwn(RANKS, type);

const DATE = /(?<![\p{N}{-])(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{N}-])/gu;
const TAG = /(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu;

// Reserve a two-character escape for a literal U+E000 and five more for the edits made after
// renderInline. Even a card holding every private-use character uses two characters per marker.
const PREFIX = '\uE000';
const LITERAL = '\uE000\uE001';
const OPEN = '\uE000a';
const CLOSE = '\uE000b';
const ESCAPES = { '{': '\uE000c', '}': '\uE000d', '>': '\uE000e' };

const quote = (s) => s.includes(PREFIX) ? s.replaceAll(PREFIX, LITERAL) : s;

// Only rich inline nodes need a lazy view for renderInline. Its alias reader checks
// ownership, and unknownRun distinguishes a missing content field from an empty one.
const FIELDS = {};
const ALIASES = ['content', 'text', 'value', 'children'];
for (const key of [
  ...ALIASES, 'title', 'type', 'items', 'marks', 'attrs', 'href', 'target', 'alias',
  'embed', 'anchor', 'name', 'note', 'resolved', 'fallback', 'label',
]) {
  FIELDS[key] = { get() { return this.inline(this.get(this.source, key), key); } };
}
const { content, ...rest } = FIELDS;
const plain = Object.create(null, rest);
const withContent = Object.create(plain, { content });

function cardReader() {
  // One cache per consumed field for the board. Do not inspect a later block or item
  // before its turn: a getter on the current one can still supply its fields.
  const fields = Object.create(null);
  function get(source, key) {
    const values = fields[key] ??= new WeakMap();
    if (values.has(source)) return values.get(source);
    const value = source[key];
    values.set(source, value);
    return value;
  }

  // A checked getter can even change a later array slot. Fetch each index in turn.
  const lists = new WeakMap();
  function* list(source) {
    if (!Array.isArray(source)) return;
    if (!lists.has(source)) lists.set(source, new Array(source.length));
    const items = lists.get(source);
    for (let i = 0; i < items.length; i++) {
      if (!Object.hasOwn(items, i)) items[i] = source[i];
      yield items[i];
    }
  }

  // Let bodyOf choose aliases as usual, with ownership tested only at the read.
  let current;
  const aliases = {
    get content() {
      const value = Object.hasOwn(current, 'content') ? get(current, 'content') : undefined;
      return Array.isArray(value) ? inline(value) : value;
    },
    get text() { return Object.hasOwn(current, 'text') ? get(current, 'text') : undefined; },
  };
  function body(source, type) {
    if (type === 'heading' || type === 'list.items[]') {
      current = source;
      const value = bodyOf(aliases, type);
      return typeof value === 'string' ? quote(value) : value;
    }
    // h1, h2 and h3 use the non-alias branch of body.
    const content = get(source, 'content');
    const values = Array.isArray(content) ? inline(content) : [];
    return values.length ? values : quote(str(get(source, 'text')));
  }

  const nodes = new WeakMap();
  const pending = [];
  function view(source, prototype) {
    const node = Object.create(prototype);
    node.source = source;
    node.get = get;
    node.inline = inline;
    return node;
  }
  function protect(source) {
    if (typeof source === 'string') return quote(source);
    if (!source || typeof source !== 'object') return source;
    if (nodes.has(source)) return nodes.get(source);
    if (Array.isArray(source)) {
      const list = [];
      nodes.set(source, list);
      pending.push(source);
      return list;
    }
    const type = get(source, 'type');
    const value = type === 'text' ? get(source, 'value') : undefined;
    if (typeof value === 'string') {
      const node = { type, value: quote(value), marks: undefined, content: undefined };
      nodes.set(source, node);
      const marks = source.marks;
      if (Array.isArray(marks)) node.marks = protect(marks);
      const content = get(source, 'content');
      if (Array.isArray(content)) node.content = protect(content);
      return node;
    }
    const node = view(source, 'content' in source ? withContent : plain);
    for (const key of ALIASES) if (Object.hasOwn(source, key)) Object.defineProperty(node, key, FIELDS[key]);
    nodes.set(source, node);
    return node;
  }
  function inline(source, key) {
    // A mark's attributes supply only the requested field. They have no inline type or aliases.
    if (key === 'attrs') return isMap(source) ? view(source, plain) : undefined;
    const result = protect(source);
    while (pending.length) {
      const input = pending.pop();
      const output = nodes.get(input);
      for (let i = 0, n = input.length; i < n; i++) output.push(protect(input[i]));
    }
    return result;
  }
  return { get, list, body, inline };
}

/** A tag's name without the / it ends in: a walk back from the end, since /\/+$/ on a long run of / not at the end is quadratic. */
function trimSlashes(name) {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) === 0x2f) end--;
  return name.slice(0, end);
}

/** A text value split into text and tag nodes, a date and each { } > marked for after the inline writer. */
function textNodes(n, value) {
  if (!/[#{}>]|\d{4}-/.test(value)) return value ? [n] : [];
  const text = (value) => ({ type: 'text', value, marks: n.marks, content: n.content });
  let marked = value.replace(DATE, `${OPEN}$1${CLOSE}`);
  if (/[{}>]/.test(marked)) marked = marked.replace(/[{}>]/g, (c) => ESCAPES[c]);
  const out = [];
  let at = 0;
  for (const m of marked.matchAll(TAG)) {
    const name = trimSlashes(m[2]);
    if (!isTagName(name)) continue;
    const start = m.index + m[1].length;
    if (start > at) out.push(text(marked.slice(at, start)));
    out.push({ type: 'tag', name });
    at = start + 1 + name.length;
  }
  if (at < marked.length) out.push(text(marked.slice(at)));
  return out;
}

// A text run under a code mark is written as a code span, as a code node is: its words stay as they are.
const isCodeRun = (n) => asList(n.marks).some((m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '') === 'code');

/** Inline content with each text node's dates, tags and { } > marked; code, code-marked text and addresses as they are. */
function marked(nodes, depth = 0) {
  if (typeof nodes === 'string') return textNodes({ type: 'text', value: nodes }, nodes);
  if (!Array.isArray(nodes) || depth > 64) return nodes;
  function one(n) {
    if (typeof n === 'string') return textNodes({ type: 'text', value: n }, n);
    if (!isMap(n)) return [n];
    const type = n.type;
    if (type === 'text') {
      const value = n.value;
      if (typeof value === 'string') return isCodeRun(n) ? [n] : textNodes(n, value);
    }
    // A code node is written as its words, whether in value or in its old children: neither is marked.
    if (type === 'code') return [n];
    const children = n.children;
    return Array.isArray(children) ? [Object.create(n, { children: { value: marked(children, depth + 1) } })] : [n];
  }
  return nodes.length === 1 ? one(nodes[0]) : nodes.flatMap(one);
}

/**
 * Each date marker pair as @{…}: an open marker up to the first close marker after it, in one walk,
 * where a regex would start again from each open marker with no close after it, a square in a long run.
 */
function dates(s) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = s.indexOf(OPEN, at);
    if (open === -1) break;
    const close = s.indexOf(CLOSE, open + OPEN.length);
    if (close === -1) break;
    out += `${s.slice(at, open)}@{${s.slice(open + OPEN.length, close)}}`;
    at = close + CLOSE.length;
  }
  return out + s.slice(at);
}

/** Inline content as one line of card Markdown: the inline writer's escapes, then dates, { } and >. */
function cardText(content) {
  const line = renderInline(marked(content), true, { oneLine: true, lineStart: true });
  const dated = line.includes(OPEN) ? dates(line) : line;
  if (!dated.includes(PREFIX)) return dated;
  return dated
    .replaceAll(ESCAPES['{'], '\\{')
    .replaceAll(ESCAPES['}'], '\\}')
    .replaceAll(ESCAPES['>'], '\\>')
    .replaceAll(LITERAL, PREFIX);
}

/** The cards of a list and the lists under its items: each task item a card, its parent item's words after ←. */
function cardsOf(list, parent, out, read, depth = 0) {
  if (depth > 32) return;
  const task = read.get(list, 'task') === true;
  for (const item of read.list(read.get(list, 'items'))) {
    const content = isMap(item) ? read.body(item, 'list.items[]') : read.inline(itemContent(item));
    const words = cardText(content);
    if (task && words !== '') out.push({ done: isMap(item) && read.get(item, 'checked') === true, text: parent ? `${words} ← ${parent}` : words });
    const children = isMap(item) && read.get(item, 'children');
    if (!Array.isArray(children)) continue;
    for (const child of read.list(children)) {
      if (isMap(child) && LIST_TYPES.includes(str(read.get(child, 'type')))) cardsOf(child, words || parent, out, read, depth + 1);
    }
  }
}

/** The doc as an Obsidian Kanban board's Markdown. */
function toKanban(doc) {
  const read = cardReader();
  const all = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const title = isMap(doc) ? nonblank(doc.title) : '';
  const lanes = [];
  let lane = { title: cardText(quote(title)) || 'Tasks', cards: [] };
  lanes.push(lane);
  for (const b of read.list(all)) {
    if (!isMap(b)) continue;
    const type = str(read.get(b, 'type'));
    if (isHeading(type)) {
      const words = cardText(read.body(b, type));
      if (words !== '') lanes.push((lane = { title: words, cards: [] }));
    } else if (LIST_TYPES.includes(type)) cardsOf(b, '', lane.cards, read);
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
