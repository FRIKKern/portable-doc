// SPDX-License-Identifier: Apache-2.0
// toKanban: a PortableDoc document's task lists as an Obsidian Kanban board, the Markdown file the
// Kanban plugin (and the Markdown kanban tools that share its shape) shows as a board. Front matter
// with kanban-plugin: board; then each heading with task items under it (up to the next heading) is a
// lane, "## words", and each task item a card, "- [ ] words" or "- [x] words"; a task nested under one
// is a card of its own in the same lane, its parent's words after " ← ". A lane whose cards are all
// done is marked **Complete**. A YYYY-MM-DD date in an item's words is the plugin's @{date}; #tags,
// links and marks are kept through the Markdown writer's inline writer, which escapes doc text, and a
// { or } of the doc is escaped too, so no words of the doc become a date or markup. Last, the settings
// footer the plugin writes. Every other block, and a heading with no tasks, is left out.

import { bodyOf } from './blocks-prose.js';
import { renderInline } from './inline.js';
import { isHeading, levelOf } from './section.js';
import { asList, isMap, str } from './util.js';

const HEAD = '---\n\nkanban-plugin: board\n\n---\n\n';
const FOOT = '%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%\n';
export const NO_TASKS = '%% No task lists in this doc: a board shows a doc\'s task items, "- [ ]" lists under headings. %%';

// Private-use stand-ins, swapped after the inline writer: an escaped brace of the doc, a date's @{ }, and
// the # of a card's #tag, which the Markdown writer would escape (a tag is #name after a space or a line start).
const [OPEN, CLOSE, DATE, END, TAG] = ['\uE000', '\uE001', '\uE002', '\uE003', '\uE004'];
const STAND_INS = /[\uE000-\uE004]/g;
const SWAP = { [OPEN]: '\\{', [CLOSE]: '\\}', [DATE]: '@{', [END]: '}', [TAG]: '#' };
const DAY = /(?<![\p{L}\p{N}-])(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{L}\p{N}-])/gu;

const isCode = (n) => /code/i.test(str(n.type)) || asList(n.marks).some((m) => m === 'code' || (isMap(m) && m.type === 'code'));

/** Doc text with its braces stood in for, each #tag marked as one, and (on a card) each date. */
function mark(s, dates) {
  const t = s.replace(STAND_INS, '').replace(/[{}]/g, (c) => (c === '{' ? OPEN : CLOSE)).replace(/(?<![^\s(])#(?=[\p{L}\p{N}_-])/gu, TAG);
  return dates ? t.replace(DAY, `${DATE}$1${END}`) : t;
}

/** The inline nodes with each text value outside code marked; links, marks and tags as they are. */
function marked(nodes, dates) {
  if (typeof nodes === 'string') return mark(nodes, dates);
  return asList(nodes).map((n) => {
    if (!isMap(n) || isCode(n)) return n;
    const out = { ...n };
    for (const key of ['value', 'text']) if (typeof n[key] === 'string') out[key] = mark(n[key], dates);
    for (const key of ['children', 'content']) if (Array.isArray(n[key])) out[key] = marked(n[key], dates);
    return out;
  });
}

/** Inline words as one escaped Markdown line, through the Markdown writer's inline writer. */
const line = (nodes, dates = false) =>
  renderInline(marked(nodes, dates), true, { oneLine: true, lineStart: true }).replace(STAND_INS, (c) => SWAP[c]);

const itemWords = (item) => (isMap(item) ? bodyOf(item, 'list.items[]') : str(item));
const isTasks = (b) => isMap(b) && b.type === 'list' && b.task === true;

/** Each task item of a task list as a card, a nested task list's items after them with their parent's words. */
function cards(list, parent, out) {
  for (const item of asList(list.items)) {
    const words = line(itemWords(item), true);
    if (words === '') continue;
    out.push({ done: isMap(item) && item.checked === true, text: parent ? `${words} \u2190 ${parent}` : words });
    for (const child of isMap(item) ? asList(item.children) : []) if (isTasks(child)) cards(child, line(itemWords(item)), out);
  }
  return out;
}

/** The doc's task lists as an Obsidian Kanban board's Markdown. */
export function toKanban(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title : 'Tasks';
  const lanes = [];
  let lane = { name: line(title), cards: [] };
  for (const b of blocks) {
    if (isHeading(b) && levelOf(b) >= 1) {
      if (lane.cards.length) lanes.push(lane);
      lane = { name: line(bodyOf(b, b.type)), cards: [] };
    } else if (isTasks(b)) cards(b, '', lane.cards);
  }
  if (lane.cards.length) lanes.push(lane);
  if (!lanes.length) return `${HEAD}${NO_TASKS}\n\n${FOOT}`;
  const written = lanes.map((l) => {
    const complete = l.cards.every((c) => c.done) ? '**Complete**\n' : '';
    return `## ${l.name}\n\n${complete}${l.cards.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text}`).join('\n')}\n\n\n`;
  });
  return `${HEAD}${written.join('')}\n${FOOT}`;
}
