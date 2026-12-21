// SPDX-License-Identifier: Apache-2.0
// render --format canvas: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc as an Obsidian JSON Canvas board (.canvas, JSON Canvas 1.0), to plan and review it as cards. A
// card is a text node for each section: a heading of level one or two (deeper when the doc has none),
// its heading and blocks as Markdown written by the Markdown writer, cut past 1,500 characters with "…"
// and a note that says so. The text before the first heading is a card of its own. Cards sit on a grid
// of 3 columns, x = col × 460 and y = row × 420, a row lower under a tall card; a card is 400 wide and
// 200 to 600 high by its lines. A doc with more than one level-one heading is in parts: each part starts
// a row, and a group node labelled with its heading holds its cards. Edges run card to card in reading
// order (right to left in a row, bottom to top to the next), and one labelled "links to" goes from a
// card to each other section a #link in it names. An image is a file node (a link node for an http
// address) under its card; a callout colours its card (warning 2, tip 4, note 5). Node ids are the
// sections' anchors, so they stay put across runs. Doc words reach the JSON only through the Markdown
// writer's escapes and JSON.stringify, so { } < > " stay text. Render-only: the writers-keep tests hold
// the registry's writers to every word, and a board cuts long sections.
import { toMarkdown, toPlainText } from '../index.js';
import { json } from '../format-kit.js';
import { slug } from '../heading-anchors.js';
import { isHeading, levelOf } from '../section.js';
import { isMap, safeImageUrl } from '../util.js';

const MAX_TEXT = 1500;
const [COL, ROW, WIDTH, PAD, IMAGE_HEIGHT] = [460, 420, 400, 30, 200];
const COLORS = { warning: '2', tip: '4', note: '5' };
const CUT = '*The rest of this section is in the doc: a card holds its first 1,500 characters.*';

/** Each map under `x`, `x` too, in document order; a loop, so any depth is safe. */
function eachMap(x, visit) {
  const stack = [x];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (isMap(v)) {
      visit(v);
      const values = Object.values(v);
      for (let i = values.length - 1; i >= 0; i--) if (values[i] && typeof values[i] === 'object') stack.push(values[i]);
    }
  }
}

/** A card's Markdown: its heading and blocks, cut past MAX_TEXT characters with … and a note. */
function cardText(heading, blocks) {
  // An empty code block has no words, and its bare fence would make a card of nothing.
  const said = blocks.filter((b) => !(b.type === 'code' && toPlainText([b]).trim() === ''));
  const text = [heading ? toMarkdown([heading]) : '', toMarkdown(said)].map((s) => s.trim()).filter(Boolean).join('\n\n');
  if (text.length <= MAX_TEXT) return text;
  const cut = text.slice(0, MAX_TEXT).replace(/[\uD800-\uDBFF]$/, '');
  return `${cut.trimEnd()}…\n\n${CUT}`;
}

/** The doc's sections, each { heading, part, blocks }, and its parts, each { heading, id }. */
function sectionsOf(blocks) {
  const tops = blocks.filter(isHeading);
  const parted = tops.filter((h) => levelOf(h) === 1).length > 1;
  const cut = parted ? 2 : Math.max(2, tops.reduce((m, h) => Math.min(m, levelOf(h)), 7));
  const sections = [];
  const parts = [];
  let part = null;
  let section = { heading: null, part, blocks: [] };
  sections.push(section);
  for (const b of blocks) {
    if (isHeading(b) && levelOf(b) <= cut) {
      if (parted && levelOf(b) === 1) parts.push((part = { heading: b }));
      sections.push((section = { heading: b, part, blocks: [] }));
    } else if (isMap(b)) section.blocks.push(b);
  }
  return { sections, parts };
}

/** The doc as a JSON Canvas board: { nodes, edges }. */
function toCanvas(doc) {
  const blocks = (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []).filter(isMap);
  const { sections, parts } = sectionsOf(blocks);
  // Every top-level heading's anchor as render --heading-ids writes it: its id, else its slug, -2 on a repeat.
  const ids = new Set();
  // The suffix each base last took: ids only grow, so every suffix below it is still taken, and the next
  // search for that base starts there, not at 2. n headings of one slug cost n steps, not n * n.
  const taken = new Map();
  const unique = (base) => {
    let id = base;
    let n = taken.get(base) ?? 2;
    for (; ids.has(id); n++) id = `${base}-${n}`;
    if (id !== base) taken.set(base, n - 1);
    ids.add(id);
    return id;
  };
  const anchors = new Map();
  for (const h of blocks.filter(isHeading)) anchors.set(h, unique((typeof h.id === 'string' ? h.id.trim() : '') || slug(toPlainText([h]).trim()) || 'section'));
  const cards = [];
  const files = [];
  const groups = new Map(parts.map((p) => [p, { cards: [], label: toPlainText([p.heading]).trim(), anchor: anchors.get(p.heading), id: unique(`part-${anchors.get(p.heading)}`) }]));
  let [col, rowY, rowHigh, partOf] = [0, 0, 0, undefined];
  for (const s of sections) {
    // A part's heading is its group's label, so the card for its own text holds no heading.
    const own = s.heading && !(s.part && s.part.heading === s.heading);
    const text = cardText(own ? s.heading : null, s.blocks);
    if (text === '') continue;
    const images = [];
    let color;
    eachMap(s.blocks, (m) => {
      if (m.type === 'image' && typeof m.src === 'string' && safeImageUrl(m.src)) images.push(m.src);
      // Only COLORS' own tones: a tone named like an inherited member (__proto__, constructor) is no colour.
      // A tone is read only while the card has no colour yet, so a later callout's tone is never turned into text.
      if (m.type !== 'callout' || color !== undefined) return;
      const value = m.tone;
      let name;
      try {
        name = String(value ?? '');
      } catch (error) {
        // A tone with no primitive form leaves the colour open for the next callout.
        if (error instanceof TypeError) return;
        throw error;
      }
      const tone = name.toLowerCase();
      if (Object.hasOwn(COLORS, tone)) color = COLORS[tone];
    });
    const height = Math.min(600, Math.max(IMAGE_HEIGHT, 60 + 24 * text.split('\n').length));
    const below = height + images.length * (IMAGE_HEIGHT + 20);
    // The next row starts at the next card past the third, and at each new part.
    if (cards.length && (col === 3 || s.part !== partOf)) {
      rowY += Math.max(ROW, rowHigh + 60) + (s.part !== partOf ? 2 * PAD + 60 : 0);
      [col, rowHigh] = [0, 0];
    }
    partOf = s.part;
    const id = s.heading ? anchors.get(s.heading) : unique('start');
    const card = { id, type: 'text', text, x: col * COL, y: rowY, width: WIDTH, height, ...(color ? { color } : {}) };
    cards.push({ card, row: rowY, section: s });
    if (s.part) groups.get(s.part).cards.push(card);
    images.forEach((src, i) => {
      const at = { x: card.x, y: card.y + height + 20 + i * (IMAGE_HEIGHT + 20), width: WIDTH, height: IMAGE_HEIGHT };
      const file = { id: unique(`${id}-image-${i + 1}`), ...(/^https?:/i.test(src) ? { type: 'link', url: src } : { type: 'file', file: src }), ...at };
      files.push(file);
      if (s.part) groups.get(s.part).cards.push(file);
    });
    rowHigh = Math.max(rowHigh, below);
    col++;
  }
  const nodes = [];
  // Groups first, so a viewer draws them under their cards.
  for (const g of groups.values()) {
    if (!g.cards.length) continue;
    const box = g.cards.reduce((b, c) => [Math.min(b[0], c.x), Math.min(b[1], c.y), Math.max(b[2], c.x + c.width), Math.max(b[3], c.y + c.height)], [Infinity, Infinity, -Infinity, -Infinity]);
    const [x, y, right, bottom] = [box[0] - PAD, box[1] - PAD - 30, box[2] + PAD, box[3] + PAD];
    nodes.push({ id: g.id, type: 'group', label: g.label, x, y, width: right - x, height: bottom - y });
  }
  for (const c of cards) nodes.push(c.card);
  for (const f of files) nodes.push(f);
  const edges = [];
  for (let i = 1; i < cards.length; i++) {
    const [a, b] = [cards[i - 1], cards[i]];
    const across = a.row === b.row;
    edges.push({ id: unique(`next-${a.card.id}`), fromNode: a.card.id, fromSide: across ? 'right' : 'bottom', toNode: b.card.id, toSide: across ? 'left' : 'top' });
  }
  // Where each anchor lands: a section's card, a part's group or the card for its own text.
  const target = new Map();
  for (const g of groups.values()) if (g.cards.length) target.set(g.anchor, g.id);
  for (const c of cards) if (c.section.heading) target.set(anchors.get(c.section.heading), c.card.id);
  for (const c of cards) {
    const to = new Set();
    eachMap(c.section.blocks, (m) => {
      if (typeof m.href !== 'string' || !m.href.startsWith('#')) return;
      const t = target.get(m.href.slice(1));
      if (t && t !== c.card.id) to.add(t);
    });
    for (const t of to) edges.push({ id: unique(`link-${c.card.id}-${t}`), fromNode: c.card.id, toNode: t, label: 'links to' });
  }
  return { nodes, edges };
}

export const writer = {
  order: 233,
  format: {
    // For Obsidian and JSON Canvas tools: the doc as a board of section cards.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card for each section on a grid, edges in reading order and to the sections it links to', key: 'canvas', ending: 'canvas', mcp: false, options: [], flags: [],
    write: (doc) => toCanvas(doc), print: json,
  },
};
