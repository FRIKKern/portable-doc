// SPDX-License-Identifier: Apache-2.0
// render --format canvas: a doc as an Obsidian JSON Canvas 1.0 board. A text card per section (the text
// before the first heading, then each top-level heading at the card level and what follows it) in
// toMarkdown's Markdown, cut past 1,500 characters with … and a line that says so; a 3-column grid
// (x = column × 460, y = row × 420, more after a card past 380 high), cards 400 wide and 200 to 600 high.
// Two or more h1s: a group per h1 around its cards. Edges in reading order, and "links to" for a #link to
// another card. A top-level image in the folder is a file node too, in the cell after its card; a card's
// colour is its first callout's tone. Ids are digits hashed from anchors. The board is objects serialised
// by JSON.stringify; each string of the doc goes in through esc. This file is the whole of the writer.
import { toMarkdown, toPlainText } from '../index.js';
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { isHeading, levelOf } from '../section.js';
import { isMap, safeImageUrl, str } from '../util.js';

const [COLUMNS, PITCH_X, PITCH_Y, WIDTH, MIN_H, MAX_H, CUT] = [3, 460, 420, 400, 200, 600, 1500];
const COLORS = { danger: '1', warning: '2', success: '4', info: '5' };

/** Doc text as a board holds it: JSON.stringify quotes it, so only the control characters JSON would spell as escapes go (tab and newline stay). */
const esc = (s) => str(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
const textOf = (b) => esc(toPlainText([b])).replace(/\s+/g, ' ').trim();
// An id of digits: FNV-1a of the key, so no word of the doc is in it and it is the same every run.
function hash(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return String(h >>> 0).padStart(10, '0');
}
// A path inside the canvas's folder, as the canvas reader takes a file node for an image.
const inFolder = (p) => p !== '' && safeImageUrl(p) === p && !/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[/\\~#]/.test(p) && !/(^|[/\\])\.\.([/\\]|$)/.test(p);

/** Each map under `x` in document order; a loop, so any depth is safe. */
function eachMap(x, visit) {
  const stack = [x];
  while (stack.length) {
    const v = stack.pop();
    if (isMap(v)) visit(v);
    const kids = Array.isArray(v) ? v : isMap(v) ? Object.values(v) : [];
    for (let i = kids.length - 1; i >= 0; i--) if (kids[i] && typeof kids[i] === 'object') stack.push(kids[i]);
  }
}

/** Each heading's anchor as render --heading-ids writes it: its id, else a slug of its words, else section; -2, -3 for a repeat. */
function anchorsOf(blocks) {
  const seen = new Set();
  const next = new Map();
  const out = new Map();
  eachMap(blocks, (h) => {
    if (!isHeading(h) || out.has(h)) return;
    const base = (typeof h.id === 'string' ? h.id.trim() : '') || slug(textOf(h)) || 'section';
    let id = base;
    // A repeated base resumes at the suffix it last took, so many headings of one text cost one step each.
    if (seen.has(id)) {
      let n = next.get(base) ?? 2;
      for (id = `${base}-${n}`; seen.has(id); id = `${base}-${++n}`);
      next.set(base, n + 1);
    }
    seen.add(id);
    out.set(h, id);
  });
  return out;
}

/** The sections a board shows: { key, blocks, part } each, part the index of its h1 when grouped. */
function sectionsOf(blocks, anchors) {
  const tops = blocks.filter((b) => isHeading(b) && textOf(b) !== '');
  const levels = [...new Set(tops.map(levelOf))].sort((a, b) => a - b);
  const cardLevel = levels[0] === 1 ? (levels[1] ?? 2) : (levels[0] ?? 1);
  const grouped = tops.filter((b) => levelOf(b) === 1).length > 1;
  const parts = [];
  const sections = [];
  let open = { key: ':start', blocks: [], part: -1 };
  sections.push(open);
  for (const b of blocks) {
    // A block with nothing to say (a heading with no words, an empty code block) is no part of a card.
    if (isHeading(b) && textOf(b) === '') continue;
    if (isMap(b) && b.type === 'code' && str(b.value) === '') continue;
    if (isHeading(b) && levelOf(b) <= cardLevel) {
      const key = anchors.get(b);
      if (grouped && levelOf(b) === 1) {
        parts.push({ key, label: textOf(b) });
        sections.push((open = { key, blocks: [], part: parts.length - 1 }));
        continue;
      }
      sections.push((open = { key, blocks: [b], part: grouped ? parts.length - 1 : -1 }));
    } else open.blocks.push(b);
  }
  return { sections: sections.filter((s) => s.blocks.length), parts, grouped };
}

/** A card's Markdown, cut past CUT characters (never inside a surrogate pair) with … and a line that says so. */
function cardText(blocks, whole) {
  const md = esc(toMarkdown(blocks)).replace(/\n+$/, '');
  if (whole || md.length <= CUT) return md;
  let end = md.lastIndexOf(' ', CUT);
  if (end < CUT * 0.8) end = /[\ud800-\udbff]/.test(md[CUT - 1]) ? CUT - 1 : CUT;
  return `${md.slice(0, end).trimEnd()}…\n\n*Cut: this section runs to ${String(md.length).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} characters; render it as Markdown for all of it.*`;
}
// A #link's target: its anchor, decoded where it is percent-encoded.
const target = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
// A card's height from its lines, a long line counting as the lines it wraps to.
const heightOf = (text) => Math.min(MAX_H, Math.max(MIN_H, 60 + 24 * text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 48)), 0)));

/**
 * The doc as a JSON Canvas board: `{ nodes, edges }` as JSON text, tab-indented as Obsidian writes it.
 * `whole: true` keeps every card's Markdown whole instead of cutting it past 1,500 characters.
 */
export function toCanvas(doc, { whole = false } = {}) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const anchors = anchorsOf(blocks);
  const { sections, parts, grouped } = sectionsOf(blocks, anchors);
  const [nodes, cards, groups] = [[], [], []];
  let [y, col, tallest, part] = [0, 0, 0, null];
  const newRow = () => {
    if (col) y += Math.max(PITCH_Y, tallest + 40);
    [col, tallest] = [0, 0];
  };
  // A node in the next cell of the grid: its id, type and words, then where it sits and its size.
  const place = (base, height, more = {}) => {
    if (col === COLUMNS) newRow();
    const node = { ...base, x: col * PITCH_X, y, width: WIDTH, height, ...more };
    tallest = Math.max(tallest, height);
    col++;
    nodes.push(node);
    if (part) part.nodes.push(node);
    return node;
  };
  for (const s of sections) {
    if (grouped && s.part !== (part?.index ?? -1)) {
      newRow();
      if (nodes.length) y += 120;
      part = s.part === -1 ? null : { index: s.part, nodes: [], ...parts[s.part] };
      if (part) groups.push(part);
    }
    const text = cardText(s.blocks, whole);
    if (text === '') continue;
    const callout = s.blocks.find((b) => isMap(b) && b.type === 'callout');
    const color = callout ? COLORS[calloutTone(callout.tone)] : undefined;
    const card = place({ id: hash(`card:${s.key}`), type: 'text', text }, heightOf(text), color ? { color } : {});
    cards.push({ node: card, blocks: s.blocks, key: s.key });
    s.blocks.forEach((b, i) => {
      if (isMap(b) && b.type === 'image' && inFolder(str(b.src).trim())) place({ id: hash(`image:${s.key}:${i}`), type: 'file', file: esc(str(b.src).trim()) }, MIN_H + 100);
    });
  }
  // A group around each part's nodes, behind them: first in the list, as JSON Canvas draws in list order.
  const boxes = groups.filter((g) => g.nodes.length).map((g) => {
    const [x0, y0, x1, y1] = g.nodes.reduce((b, n) => [Math.min(b[0], n.x), Math.min(b[1], n.y), Math.max(b[2], n.x + n.width), Math.max(b[3], n.y + n.height)], [Infinity, Infinity, -Infinity, -Infinity]);
    return { id: hash(`group:${g.key}`), type: 'group', label: esc(g.label), x: x0 - 40, y: y0 - 60, width: x1 - x0 + 80, height: y1 - y0 + 100 };
  });
  // Each anchor (a heading's, a block's id) in the card that holds it; an h1 drawn as a group lands in its first card.
  const home = new Map();
  for (const c of cards) {
    if (!home.has(c.key)) home.set(c.key, c.node);
    eachMap(c.blocks, (m) => {
      const id = isHeading(m) ? anchors.get(m) : typeof m.id === 'string' ? m.id.trim() : '';
      if (id && !home.has(id)) home.set(id, c.node);
    });
  }
  for (const g of groups) if (!home.has(g.key) && g.nodes.some((n) => n.type === 'text')) home.set(g.key, g.nodes.find((n) => n.type === 'text'));
  const edges = [];
  cards.forEach((c, i) => {
    const next = cards[i + 1]?.node;
    if (next) {
      const across = next.y === c.node.y;
      edges.push({ id: hash(`next:${c.node.id}`), fromNode: c.node.id, fromSide: across ? 'right' : 'bottom', toNode: next.id, toSide: across ? 'left' : 'top' });
    }
    const linked = new Set();
    eachMap(c.blocks, (m) => {
      const href = typeof m.href === 'string' ? m.href.trim() : '';
      const to = href.startsWith('#') ? home.get(target(href.slice(1))) : undefined;
      if (to && to !== c.node && !linked.has(to.id)) {
        linked.add(to.id);
        edges.push({ id: hash(`link:${c.node.id}:${to.id}`), fromNode: c.node.id, toNode: to.id, label: 'links to' });
      }
    });
  });
  return `${JSON.stringify({ nodes: [...boxes, ...nodes], edges }, null, '\t')}\n`;
}

export const writer = {
  order: 265,
  format: {
    // Not a playground tab yet.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card per section in a grid, linked in reading order and by their links', key: 'canvas', ending: 'canvas', mcp: true, options: [], flags: [],
    write: (doc) => toCanvas(doc),
  },
  registry: [
    // JSON Canvas: every card whole, as the keep tests read every word; packages/text/canvas-writer.test.mjs pins the cut.
    { order: 225, name: 'JSON Canvas', package: '@portable-doc/text', export: 'toCanvas', writes: 'canvas', write: (blocks) => ({ output: toCanvas(blocks, { whole: true }) }) },
  ],
};

// Each card is readable Markdown's text inside a JSON string, where a line end is \n: the keep tests that
// read a format's markup read readable Markdown's, and packages/text/canvas-writer.test.mjs pins the board.
// The topics a test reads by a format's own markup: a card's is Markdown, read where readable Markdown's is.
const MARKDOWN_TOPICS = ['callouts', 'code', 'code-tabs', 'diagrams', 'embeds', 'equations', 'escape', 'expandables', 'footnotes', 'images', 'item-blocks', 'link-words', 'lists', 'marks', 'quotes', 'spans', 'stats', 'steps', 'terminal'];
const AS_MARKDOWN = (what) => `a card holds readable Markdown's text as a JSON string, so its ${what} keeps are read where readable Markdown's are; packages/text/canvas-writer.test.mjs pins the board`;

// What each writers-keep test reads of this file's registry writer, by test; render, MCP and the playground read only `writer`.
export const keeps = {
  'JSON Canvas': {
    anchors: { noAnchors: 'a board has no anchors: a card id is digits hashed from its anchor, and a link to another section is a "links to" edge' },
    'block-ids': { noAnchors: 'a board has no anchors: a card id is digits hashed from its section, and a block id is no place a link can land' },
    ...Object.fromEntries(MARKDOWN_TOPICS.map((topic) => [topic, { unread: AS_MARKDOWN(topic) }])),
    meta: { unread: "a board is nodes and edges: JSON Canvas has no field for the doc's meta" },
    parse: { parse: { as: 'json' } },
    title: { unread: "a board is nodes and edges: JSON Canvas has no field for the doc's title or language" },
    words: { unread: "a card's words are inside a JSON string, where a line end is \\n and would join an n to the next word; readable Markdown's words are read" },
  },
};
