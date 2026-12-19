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

const DATE = /(?<![\p{N}{-])(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{N}-])/gu;
const TAG = /(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu;

// Reserve a two-character escape for a literal U+E000 and five more for the edits made after
// renderInline. Even a card holding every private-use character uses two characters per marker.
const PREFIX = '\uE000';
const LITERAL = '\uE000\uE001';
const OPEN = '\uE000a';
const CLOSE = '\uE000b';
const ESCAPES = { '{': '\uE000c', '}': '\uE000d', '>': '\uE000e' };

// Shared accessors for the fields the board and renderInline consume. Cache on the
// protected node, so even slices of a text run share their original receiver's one read.
const FIELDS = {};
const ALIASES = ['content', 'text', 'value', 'children'];
for (const key of [
  ...ALIASES, 'blocks', 'title', 'type', 'task', 'items', 'checked', 'marks', 'attrs',
  'href', 'target', 'alias', 'embed', 'anchor', 'name', 'note', 'resolved', 'fallback', 'label',
]) {
  const cached = Symbol(key);
  FIELDS[key] = {
    get() {
      const node = this.read(this.source);
      if (!(cached in node)) node[cached] = this.read(this.source[key]);
      return node[cached];
    },
  };
}

// readItem checks ownership of alias fields. unknownRun also tests 'content' in node.
const { content, ...rest } = FIELDS;
const plain = Object.create(null, rest);
const withContent = Object.create(plain, { content });

function cardReader() {
  const nodes = new WeakMap();
  const pending = [];
  function protect(source) {
    if (typeof source === 'string') return source.replaceAll(PREFIX, LITERAL);
    if (!source || typeof source !== 'object') return source;
    if (nodes.has(source)) return nodes.get(source);
    if (Array.isArray(source)) {
      nodes.set(source, []);
      pending.push(source);
    } else {
      const node = Object.create('content' in source ? withContent : plain);
      node.source = source;
      node.read = read;
      for (const key of ALIASES) if (Object.hasOwn(source, key)) Object.defineProperty(node, key, FIELDS[key]);
      nodes.set(source, node);
    }
    return nodes.get(source);
  }
  function read(source) {
    const result = protect(source);
    // Nested arrays can be deeper than the inline writer's limit. Avoid recursing into them.
    while (pending.length) {
      const input = pending.pop();
      const list = nodes.get(input);
      for (let i = 0, n = input.length; i < n; i++) list.push(protect(input[i]));
    }
    return result;
  }
  return read;
}

// Override a field for the inline writer without spreading a node or invoking other getters.
function withField(node, name, value) {
  return Object.create(node, { [name]: { value } });
}

/** A tag's name without the / it ends in: a walk back from the end, since /\/+$/ on a long run of / not at the end is quadratic. */
function trimSlashes(name) {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) === 0x2f) end--;
  return name.slice(0, end);
}

/** A text value split into text and tag nodes, a date and each { } > marked for after the inline writer. */
function textNodes(n, value) {
  const marked = value
    .replace(DATE, `${OPEN}$1${CLOSE}`)
    .replace(/[{}>]/g, (c) => ESCAPES[c]);
  const out = [];
  let at = 0;
  for (const m of marked.matchAll(TAG)) {
    const name = trimSlashes(m[2]);
    if (!isTagName(name)) continue;
    const start = m.index + m[1].length;
    out.push(withField(n, 'value', marked.slice(at, start)), { type: 'tag', name });
    at = start + 1 + name.length;
  }
  out.push(withField(n, 'value', marked.slice(at)));
  return out.filter((x) => x.type === 'tag' || x.value !== '');
}

// A text run under a code mark is written as a code span, as a code node is: its words stay as they are.
const isCodeRun = (n) => asList(n.marks).some((m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '') === 'code');

/** Inline content with each text node's dates, tags and { } > marked; code, code-marked text and addresses as they are. */
function marked(nodes, depth = 0) {
  if (typeof nodes === 'string') return textNodes({ type: 'text' }, nodes);
  if (!Array.isArray(nodes) || depth > 64) return nodes;
  return nodes.flatMap((n) => {
    if (typeof n === 'string') return textNodes({ type: 'text' }, n);
    if (!isMap(n)) return [n];
    const type = n.type;
    if (type === 'text') {
      const value = n.value;
      if (typeof value === 'string') return isCodeRun(n) ? [n] : textNodes(n, value);
    }
    // A code node is written as its words, whether in value or in its old children: neither is marked.
    if (type === 'code') return [n];
    const children = n.children;
    return Array.isArray(children) ? [withField(n, 'children', marked(children, depth + 1))] : [n];
  });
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
  return dates(renderInline(marked(content), true, { oneLine: true, lineStart: true }))
    .replaceAll(ESCAPES['{'], '\\{')
    .replaceAll(ESCAPES['}'], '\\}')
    .replaceAll(ESCAPES['>'], '\\>')
    .replaceAll(LITERAL, PREFIX);
}

/** The cards of a list and the lists under its items: each task item a card, its parent item's words after ←. */
function cardsOf(list, parent, out, read, depth = 0) {
  if (depth > 32) return;
  const task = list.task === true;
  for (const item of asList(list.items)) {
    // A legacy string item can hold JSON. Decode it before protecting the parsed fields.
    const content = typeof item === 'string' ? read(itemContent(item.replaceAll(LITERAL, PREFIX))) : itemContent(item);
    const words = cardText(content);
    if (task && words !== '') out.push({ done: isMap(item) && item.checked === true, text: parent ? `${words} ← ${parent}` : words });
    for (const child of isMap(item) ? asList(item.children) : []) {
      if (isMap(child) && LIST_TYPES.includes(str(child.type))) cardsOf(child, words || parent, out, read, depth + 1);
    }
  }
}

/** The doc as an Obsidian Kanban board's Markdown. */
function toKanban(input) {
  const read = cardReader();
  const doc = read(input);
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
