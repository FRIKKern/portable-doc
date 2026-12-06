// SPDX-License-Identifier: Apache-2.0
// render --format canvas: its row of the render formats (formats.js) and its writer in the registry (scripts/lib/writers.mjs). This file is the whole of it.
//
// A doc as an Obsidian JSON Canvas board (.canvas, JSON Canvas 1.0), to plan and review it visually: a
// text card per section (each heading of level one or two starts one; the blocks before the first are a
// card of their own), its heading and blocks as Markdown written by the Markdown writer, which escapes
// the words (\< \[ \* …), cut past 1,500 characters with … and a notice. Cards go in reading order on a
// grid of 3 columns, x = column × 460 and y = row × 420, 400 wide and 200 to 600 high by their lines; a
// row under a card taller than 400 moves down to clear it. When the doc has more than one level-one
// heading, each part (a level-one heading and the sections under it) starts a row and has a group around
// its cards, labelled with its words. An edge runs from each card to the next (right to left in a row,
// bottom to top to a new row), and one labelled "links to" from a card to each other card a #link inside
// it lands in. A section's images are file nodes (a web address a link node, another scheme none) to the
// right of the grid in its card's row. A callout gives its card a colour by tone: warning 2, tip 4, note 5, danger 1. Node ids
// come from the section anchors (heading-anchors.js), so they are the same on every run. The board is
// built as objects and written by JSON.stringify, which escapes " \ and control characters, so no doc
// text (with { } < > or anything else) leaves its string.
import { body } from '../blocks-prose.js';
import { calloutTone } from '../callout-tone.js';
import { anchor } from '../heading-anchors.js';
import { toMarkdown } from '../index.js';
import { inlineText } from '../inline.js';
import { isMap, safeImageUrl, str } from '../util.js';

const [COLUMNS, STEP_X, STEP_Y, WIDTH, PAD, PART_GAP, IMAGE] = [3, 460, 420, 400, 20, 60, 200];
const MOST = 1500;
const CUT_NOTICE = '*Cut: this section is longer than 1,500 characters. Render the doc as Markdown to read all of it.*';
const COLORS = { warning: '2', success: '4', info: '5', danger: '1' };
const RANKS = { h1: 1, h2: 2, h3: 3 };
const isHeading = (type) => type === 'heading' || Object.hasOwn(RANKS, type);

function rankOf(b) {
  const n = RANKS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** A card's height: 40 and 24 a line, from 200 to 600. */
const heightOf = (text) => Math.min(600, Math.max(200, 40 + 24 * text.split('\n').length));

/** Each #link's fragment in a block, at any depth (at most 64 down). */
function fragments(v, out, depth = 0) {
  if (depth > 64 || v === null || typeof v !== 'object') return out;
  if (typeof v.href === 'string' && v.href.startsWith('#')) out.push(v.href.slice(1));
  for (const x of Array.isArray(v) ? v : Object.values(v)) fragments(x, out, depth + 1);
  return out;
}

/** The doc's sections: a heading of level one or two starts one; each keeps its blocks, anchors, part, images and colour. */
function sectionsOf(blocks) {
  const seen = new Set();
  const out = [];
  let s = null;
  let part = null;
  for (const b of blocks) {
    const head = isMap(b) && isHeading(str(b.type));
    const words = head ? inlineText(body(b)).replace(/\s+/g, ' ').trim() : '';
    const id = head ? anchor(seen, b.id, inlineText(body(b))) : null;
    if (head && words !== '' && rankOf(b) <= 2) {
      if (rankOf(b) === 1) part = id;
      out.push((s = { id, words, level: rankOf(b), part, blocks: [], anchors: [], images: [], color: undefined }));
    } else if (!s) out.push((s = { id: '', words: '', level: 0, part: null, blocks: [], anchors: [], images: [], color: undefined }));
    s.blocks.push(b);
    if (id !== null) s.anchors.push(id);
    const src = isMap(b) && b.type === 'image' ? safeImageUrl(str(b.src)) : '';
    if (src && (/^https?:/i.test(src) || !/^[a-z][a-z0-9+.-]*:/i.test(src))) s.images.push(src);
    if (isMap(b) && b.type === 'callout' && s.color === undefined) s.color = COLORS[calloutTone(b.tone)];
  }
  return out;
}

/** A section's Markdown, cut past 1,500 characters at its last blank line (a code fence left open is closed) with … and a notice. */
function cardText(doc, s, cut) {
  const md = toMarkdown(isMap(doc) ? { ...doc, blocks: s.blocks } : s.blocks).trimEnd();
  if (!cut || md.length <= MOST) return md;
  const head = md.slice(0, MOST);
  const blank = head.lastIndexOf('\n\n');
  const kept = (blank > 0 ? head.slice(0, blank) : head).trimEnd();
  const fence = (kept.match(/^ {0,3}```/gm) ?? []).length % 2 ? '\n```' : '';
  return `${kept}…${fence}\n\n${CUT_NOTICE}`;
}

/** The doc's board as { nodes, edges } and its cards' texts; `cut` false keeps every section whole. */
function board(doc, cut = true) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const sections = sectionsOf(blocks).map((s) => ({ ...s, text: cardText(doc, s, cut) })).filter((s) => s.text !== '');
  const grouped = sections.filter((s) => s.level === 1).length > 1;
  const cards = [];
  const groups = new Map();
  let [col, y, tall, row, shelf] = [0, 0, 0, 0, 0];
  for (const [i, s] of sections.entries()) {
    const newPart = grouped && i > 0 && s.part !== sections[i - 1].part;
    if (i > 0 && (col === COLUMNS || newPart)) [col, y, tall, row, shelf] = [0, y + Math.max(STEP_Y, tall + PAD) + (newPart ? PART_GAP : 0), 0, row + 1, 0];
    const card = { id: s.id ? `card:${s.id}` : 'card', type: 'text', text: s.text, x: col * STEP_X, y, width: WIDTH, height: heightOf(s.text), ...(s.color && { color: s.color }) };
    // Images to the right of the grid in the card's row, after those of the row's earlier cards.
    const images = s.images.map((src, n) => {
      const at = { x: COLUMNS * STEP_X + shelf++ * (IMAGE + PAD), y, width: IMAGE, height: IMAGE };
      const id = `${card.id}:image:${n + 1}`;
      return /^https?:/i.test(src) ? { id, type: 'link', url: src, ...at } : { id, type: 'file', file: src.replace(/^\.\//, ''), ...at };
    });
    cards.push({ card, images, row, s });
    if (grouped && s.part) {
      if (!groups.has(s.part)) groups.set(s.part, []);
      for (const n of [card].concat(images)) groups.get(s.part).push(n);
    }
    [col, tall] = [col + 1, Math.max(tall, card.height)];
  }
  const nodes = [];
  for (const [part, members] of groups) {
    const s = sections.find((x) => x.id === part);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const m of members) [x0, y0, x1, y1] = [Math.min(x0, m.x), Math.min(y0, m.y), Math.max(x1, m.x + m.width), Math.max(y1, m.y + m.height)];
    nodes.push({ id: `group:${part}`, type: 'group', label: s ? s.words : part, x: x0 - PAD, y: y0 - PAD, width: x1 - x0 + 2 * PAD, height: y1 - y0 + 2 * PAD });
  }
  for (const { card, images } of cards) for (const n of [card].concat(images)) nodes.push(n);
  const edges = [];
  const owner = new Map();
  for (const { card, s } of cards) for (const a of s.anchors) owner.set(a, card.id);
  for (const [i, { card, row }] of cards.entries()) {
    const next = cards[i + 1];
    if (next) edges.push({ id: `next:${card.id}:${next.card.id}`, fromNode: card.id, fromSide: next.row === row ? 'right' : 'bottom', toNode: next.card.id, toSide: next.row === row ? 'left' : 'top' });
  }
  for (const { card, s } of cards) {
    const to = new Set(fragments(s.blocks, []).map((f) => owner.get(f)).filter((id) => id && id !== card.id));
    for (const id of to) edges.push({ id: `link:${card.id}:${id}`, fromNode: card.id, toNode: id, label: 'links to' });
  }
  return { nodes, edges, texts: cards.map(({ card }) => card.text) };
}

/** The doc (a { blocks } object or a block array) as JSON Canvas 1.0 text, tab-indented as Obsidian writes it. */
export function toCanvas(doc) {
  const { nodes, edges } = board(doc);
  return `${JSON.stringify({ nodes, edges }, null, '\t')}\n`;
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. Obsidian opens the file as a board; nothing is read or fetched.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card per section on a grid, linked in reading order and to the sections they link to', key: 'canvas', ending: 'canvas', mcp: true, options: [], flags: [],
    write: (doc) => toCanvas(doc),
  },
  registry: [
    // The board's cards as a reader sees them: each section's Markdown, uncut, in reading order. The
    // layout, edges and groups are pinned by packages/text/canvas-writer.test.mjs.
    { order: 219, name: 'JSON Canvas cards', package: '@portable-doc/text', export: 'toCanvas', writes: 'markdown', write: (blocks) => ({ output: ((t) => (t.length ? `${t.join('\n\n')}\n` : ''))(board(blocks, false).texts) }) },
  ],
};

// What each writers-keep test reads of this file's registry writer: its cards' text is the Markdown
// writer's, section by section, so it keeps and loses what readable Markdown does. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'JSON Canvas cards': {
    anchors: { noAnchors: "a card's Markdown carries no heading id: the board reaches a section by its node id (card:<anchor>) and its links-to edges, which canvas-writer.test.mjs pins" },
    'block-ids': {
      excused: [['block', 'Markdown has no anchor of its own for a block; toMarkdown writes no <a id> before one, so a #link to it lands nowhere in a card']],
    },
    callouts: { shows: 'label' },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    'eyebrow-badge': {
      drops: [
        ['tone', "a badge's colour: its tone is written as a word in its brackets, so no meaning rides on colour alone"],
        ['anchor', "a badge's placement: under the byline or in the flow, a layout a card's Markdown has no place for"],
      ],
    },
    headings: { read: true },
    'item-blocks': {
      excused: [
        ['stats', 'inside', 'the writer keeps it, a nested list in the item with the paragraph after it indented under the item; fromMarkdown reads a paragraph after a nested list in an item as the next item'],
        ['stats', 'numbering', 'the writer keeps it, a nested list in the item with the paragraph after it indented under the item; fromMarkdown reads a paragraph after a nested list in an item as the next item'],
      ],
    },
    'link-words': {
      excused: [['title', "no writer writes a link mark's title yet: the renderers read only its href"]],
    },
    meta: { noPlace: "a board of the doc's sections: a card holds a section, and no card holds the meta" },
    parse: { parse: { as: null, why: "the cards' Markdown takes any text; the board around it is JSON.stringify's, which canvas-writer.test.mjs parses back with { } < > \" in the doc's text" } },
    steps: { form: /^ *\d+\. /m },
    title: {
      excused: { title: "a board of the doc's sections: the file's name is its title in Obsidian, and no card holds it" },
      lang: null,
    },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
