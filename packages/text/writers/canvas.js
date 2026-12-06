// SPDX-License-Identifier: Apache-2.0
// render --format canvas: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc laid out as an Obsidian JSON Canvas board (JSON Canvas 1.0), to plan and review it visually: a
// text card per section, its heading and blocks as Markdown written by the Markdown writer, cut past
// 1,500 characters with … and a notice line. A section is cut at the shallowest heading level that is
// not a lone title; with more than one level-one heading each level-one part is a group around its
// sections' cards, and the part's own blocks before its first section are a card of their own. Cards
// go on a grid of 3 columns, x = column × 460 and y = row × 420 (a row is as tall as its tallest card
// needs), 400 wide and 200 to 600 high by their lines; each part starts a row. An image at a section's
// top level is a file node in the slot after its card, not in the card's text. Edges join each card
// to the next in reading order, and each link from one section to an anchor in another is a
// "links to" edge. A card's colour is its first callout's tone: danger 1, warning 2, tip 4, note 5.
// Node ids are the section anchors (a heading's own id, else a slug of its words, -2 for a repeat),
// so they are equal across runs. Card text is the Markdown writer's, its escapes kept (\< for a tag);
// every doc text goes through canvasText, and the JSON is objects serialised by JSON.stringify, so no
// doc text ends a string or opens markup. Render-only: a card keeps 1,500 characters, and the
// writers-keep tests hold the registry's writers to every word.
import { toMarkdown, toPlainText } from '../index.js';
import { calloutTone } from '../callout-tone.js';
import { json } from '../format-kit.js';
import { anchor } from '../heading-anchors.js';
import { isHeading, levelOf } from '../section.js';
import { asList, isMap, safeImageUrl, str } from '../util.js';

const MOST = 1500;
const [COL, ROW, WIDTH, PART_GAP] = [460, 420, 400, 60];
const COLORS = { danger: '1', warning: '2', success: '4', info: '5' };
const NOTICE = '*Cut: this section is longer than a card shows; the doc holds all of it.*';

/** Doc text as canvas text: control characters out (tab and newline kept), and one line for a label. */
const canvasText = (s, { oneLine = false } = {}) => {
  const clean = str(s).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ');
  return oneLine ? clean.replace(/\s+/g, ' ').trim() : clean;
};

const plain = (b) => toPlainText([b]).trim();

/** Each map under `x`, `x` too, depth first, in order; a loop, so any depth is safe. */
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

/** The card's text: its blocks as Markdown, cut past MOST characters with … and the notice. */
function cardText(blocks) {
  const md = canvasText(toMarkdown({ blocks })).trim();
  const chars = Array.from(md);
  return chars.length <= MOST ? md : `${chars.slice(0, MOST).join('').trimEnd()}…\n\n${NOTICE}`;
}

/** A card's height from its lines, each about 48 characters wide: 200 to 600. */
const heightOf = (text) => Math.min(600, Math.max(200, 40 + 26 * text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 48)), 0)));

/** The doc as a JSON Canvas board: { nodes, edges }. */
function toCanvas(doc) {
  const all = (Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : []).filter(isMap);
  const seen = new Set();
  const anchors = new Map(all.filter(isHeading).map((h) => [h, anchor(seen, h.id, plain(h))]));
  const levels = [...anchors.keys()].map(levelOf);
  const count = (l) => levels.filter((x) => x === l).length;
  const grouped = count(1) > 1;
  const distinct = [...new Set(levels)].sort();
  const deeper = distinct.find((l) => l > distinct[0]);
  const level = grouped ? (deeper ?? 1) : distinct[0] !== undefined && count(distinct[0]) === 1 && deeper ? deeper : (distinct[0] ?? 1);

  // Parts (a level-one heading's, when grouped) of sections, each its heading (or none) and blocks.
  const parts = [{ head: null, sections: [] }];
  let section = null;
  for (const b of all) {
    const l = isHeading(b) ? levelOf(b) : 7;
    if (grouped && l === 1 && level > 1) {
      parts.push({ head: b, sections: [] });
      parts.at(-1).sections.push((section = { head: b, blocks: [] }));
    } else if (l <= level) parts.at(-1).sections.push((section = { head: b, blocks: [b] }));
    else if (section) section.blocks.push(b);
    else parts[0].sections.push((section = { head: null, blocks: [b] }));
  }

  const nodes = [];
  const groups = [];
  const cards = [];
  const target = new Map();
  let y = 0;
  for (const part of parts) {
    const placed = [];
    let [col, tallest] = [0, 0];
    const place = (node) => {
      const n = { id: node.id, type: node.type, x: col * COL, y, ...node };
      placed.push(n);
      nodes.push(n);
      tallest = Math.max(tallest, n.height);
      if (++col === 3) [col, y, tallest] = [0, y + Math.max(ROW, tallest + 20), 0];
      return n;
    };
    for (const s of part.sections) {
      const id = s.head ? anchors.get(s.head) : anchor(seen, '', 'start');
      const images = s.blocks.filter((b) => b.type === 'image' && safeImageUrl(str(b.src).trim()));
      // A block with no words (an empty code block, table or paragraph) adds nothing to a card.
      const text = cardText(s.blocks.filter((b) => !images.includes(b) && plain(b) !== ''));
      if (text !== '') {
        const tone = s.blocks.find((b) => b.type === 'callout');
        const color = tone ? COLORS[calloutTone(tone.tone)] : undefined;
        const card = place({ id, type: 'text', text, width: WIDTH, height: heightOf(text), ...(color ? { color } : {}) });
        cards.push({ card, blocks: s.blocks });
      }
      for (const img of images) place({ id: anchor(seen, '', `${id} image`), type: 'file', file: canvasText(str(img.src).trim(), { oneLine: true }), width: WIDTH, height: 300 });
      // Each heading's anchor leads to this card; a part's own heading with no card leads to its group.
      for (const h of [s.head, ...s.blocks].filter(isHeading)) target.set(anchors.get(h), text !== '' ? id : null);
    }
    if (col > 0) y += Math.max(ROW, tallest + 20);
    if (part.head && placed.length) {
      const [x0, y0, x1, y1] = placed.reduce(([a, b, c, d], n) => [Math.min(a, n.x), Math.min(b, n.y), Math.max(c, n.x + n.width), Math.max(d, n.y + n.height)], [Infinity, Infinity, -Infinity, -Infinity]);
      const g = { id: anchor(seen, '', `${anchors.get(part.head)} part`), type: 'group', label: canvasText(plain(part.head), { oneLine: true }), x: x0 - 20, y: y0 - 20, width: x1 - x0 + 40, height: y1 - y0 + 40 };
      groups.push(g);
      if (!target.get(anchors.get(part.head))) target.set(anchors.get(part.head), g.id);
      y += PART_GAP;
    }
  }

  const edges = [];
  const edge = (from, to, sides, label) => edges.push({ id: anchor(seen, '', `${from.id} to ${to.id}`), fromNode: from.id, fromSide: sides[0], toNode: to.id, toSide: sides[1], ...(label ? { label } : {}) });
  for (let i = 1; i < cards.length; i++) {
    const [a, b] = [cards[i - 1].card, cards[i].card];
    edge(a, b, a.y === b.y ? ['right', 'left'] : ['bottom', 'top']);
  }
  const byId = new Map([...groups, ...nodes].map((n) => [n.id, n]));
  for (const { card, blocks } of cards) {
    const to = new Set();
    eachMap(blocks, (m) => {
      const href = m.type === 'link' ? str(m.href ?? m.attrs?.href) : '';
      const goal = href.startsWith('#') ? target.get(href.slice(1)) : undefined;
      if (goal && goal !== card.id) to.add(goal);
    });
    for (const id of to) edge(card, byId.get(id), ['right', 'left'], 'links to');
  }
  return { nodes: [...groups, ...nodes], edges };
}

export const writer = {
  order: 234,
  format: {
    // For Obsidian and every JSON Canvas app: the doc as a board of cards to plan and review it.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card per section on a grid, a group per part, edges in reading order and for links between sections', key: 'canvas', ending: 'canvas', mcp: true, options: [], flags: [],
    write: (doc) => toCanvas(doc), print: json,
  },
};
