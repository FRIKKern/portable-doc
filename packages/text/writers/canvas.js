// SPDX-License-Identifier: Apache-2.0
// render --format canvas: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc laid out as an Obsidian JSON Canvas board (JSON Canvas 1.0, the .canvas files Obsidian and
// other canvas tools open), to plan and review it visually: a text card per top-level section (a
// heading and the blocks up to the next heading; the blocks above the first heading are a card too),
// its text the Markdown writer's, cut past 1,500 characters with … and a line saying so. The cards
// sit three to a row: x = column × 460, width 400, height from the line count (200 to 600), and each
// row 420 below the last, or more when a card and its images are taller. A doc with more than one
// level-one heading puts each part in a group node labelled by its heading, which its card then
// leaves out, so the canvas reader reads the same headings back; each part starts a row. An image
// is a file node (a link node for a full address) under its card. Edges run card to card in reading
// order, and "links to" from a card to each other section a #anchor link in it names. Node ids are
// the section anchors (a heading's id, else a slug of its words, -2 and -3 for a repeat), so a
// board is the same on every run. A section holding a callout takes its tone's colour. The board is built as objects and written by
// canvasJson: JSON.stringify, then < > & as \u escapes, so doc text stays text in a string.
// Render-only: the writers-keep tests hold the registry's writers to every word, and a board cuts
// long sections.
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { toMarkdown, toPlainText } from '../index.js';
import { isHeading, levelOf } from '../section.js';
import { isMap, safeImageUrl, str } from '../util.js';

const MOST = 1500;
const [COLUMNS, STEP_X, STEP_Y, WIDTH] = [3, 460, 420, 400];
const [LOW, HIGH, LINE] = [200, 600, 26];
const [PAD, PART_GAP, IMAGE_HEIGHT, GAP] = [40, 100, 240, 20];
const COLORS = { danger: '1', warning: '2', success: '4', info: '5' };

/** The board as JSON: each string JSON-escaped, and < > & and the two line separators as \u escapes. */
const canvasJson = (board) =>
  `${JSON.stringify(board, null, '\t').replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;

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

/** An id maker: each base as it is, then -2, -3 for a repeat; a repeated base resumes where it stopped, so many cost a step each. */
function ids() {
  const used = new Set();
  const next = new Map();
  return (base) => {
    let id = base;
    if (used.has(id)) {
      let n = next.get(base) ?? 2;
      for (id = `${base}-${n}`; used.has(id); id = `${base}-${++n}`);
      next.set(base, n + 1);
    }
    used.add(id);
    return id;
  };
}

/** Markdown cut past MOST characters at a space or line end, with … and a line saying so. */
function cut(md) {
  if (md.length <= MOST) return md;
  const head = md.slice(0, MOST).replace(/[\uD800-\uDBFF]$/, '');
  const at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
  return `${(at > MOST / 2 ? head.slice(0, at) : head).trimEnd()}…\n\n*Cut at 1,500 characters: the whole section is in the doc.*`;
}

/** The doc as a JSON Canvas board's { nodes, edges }. */
function toCanvas(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const words = (h) => toPlainText([h]).replace(/\s+/g, ' ').trim();
  // Sections: a heading with words and the blocks up to the next, each with its anchor.
  const idOf = ids();
  const sections = [{ anchor: null, level: 0, title: '', blocks: [] }];
  for (const b of blocks) {
    const title = isHeading(b) ? words(b) : '';
    if (title) sections.push({ anchor: idOf((typeof b.id === 'string' ? b.id.trim() : '') || slug(title) || 'section'), level: levelOf(b), title, blocks: [b] });
    else sections.at(-1).blocks.push(b);
  }
  const grouped = sections.filter((s) => s.level === 1).length > 1;
  sections[0].anchor = idOf('top');

  const nodes = [];
  const edges = [];
  const cards = [];
  const target = new Map();
  let row = { y: 0, col: 0, tall: 0 };
  const nextRow = (extra = 0) => (row = { y: row.y + Math.max(STEP_Y, row.tall + PAD) + extra, col: 0, tall: 0 });
  let part = null;
  // A part's group box: around its nodes, or an empty card's room where it has none.
  const close = () => {
    if (!part) return;
    if (part.nodes.length === 0) {
      Object.assign(part.group, { x: -PAD, y: row.y - PAD, width: WIDTH + 2 * PAD, height: LOW + 2 * PAD });
      row.tall = LOW;
      return;
    }
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const n of part.nodes) [x0, y0, x1, y1] = [Math.min(x0, n.x), Math.min(y0, n.y), Math.max(x1, n.x + n.width), Math.max(y1, n.y + n.height)];
    Object.assign(part.group, { x: x0 - PAD, y: y0 - PAD, width: x1 - x0 + 2 * PAD, height: y1 - y0 + 2 * PAD });
  };
  for (const s of sections) {
    if (grouped && s.level === 1) {
      close();
      if (row.col > 0 || row.tall > 0) nextRow(PART_GAP);
      part = { group: { id: idOf(`${s.anchor}-part`), type: 'group', label: s.title }, nodes: [] };
      nodes.push(part.group);
      target.set(s.anchor, part.group.id);
    }
    // An empty code block says nothing on a card, so it makes none.
    const own = (grouped && s.level === 1 ? s.blocks.slice(1) : s.blocks).filter((b) => !(isMap(b) && b.type === 'code' && !str(b.value).trim()));
    const md = toMarkdown(own).trim();
    if (!md) continue;
    if (row.col === COLUMNS) nextRow();
    const text = cut(md);
    // A line of about 48 characters fits a 400-wide card; a longer one wraps.
    const lines = text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / 48)), 0);
    const height = Math.min(HIGH, Math.max(LOW, 80 + lines * LINE));
    const card = { id: s.anchor, type: 'text', text, x: row.col * STEP_X, y: row.y, width: WIDTH, height };
    let tone = '';
    const hrefs = [];
    const images = [];
    eachMap(own, (m) => {
      if (m.type === 'callout' && !tone) tone = COLORS[calloutTone(m.tone)] ?? '';
      if (m.type === 'image' && safeImageUrl(m.src)) images.push(safeImageUrl(m.src));
      for (const h of [m.href, isMap(m.attrs) ? m.attrs.href : undefined]) if (typeof h === 'string' && h.startsWith('#') && h.length > 1) hrefs.push(h.slice(1));
    });
    if (tone) card.color = tone;
    nodes.push(card);
    part?.nodes.push(card);
    let bottom = card.y + height;
    for (const src of [...new Set(images)]) {
      const full = /^[a-z][a-z0-9+.-]*:/i.test(src);
      const image = { id: idOf(`${s.anchor}-image`), type: full ? 'link' : 'file', ...(full ? { url: src } : { file: src }), x: card.x, y: bottom + GAP, width: WIDTH, height: IMAGE_HEIGHT };
      nodes.push(image);
      part?.nodes.push(image);
      bottom = image.y + IMAGE_HEIGHT;
    }
    row.tall = Math.max(row.tall, bottom - row.y);
    row.col += 1;
    target.set(s.anchor, card.id);
    cards.push({ card, hrefs });
  }
  close();
  cards.forEach(({ card }, i) => {
    const to = cards[i + 1]?.card;
    if (!to) return;
    const side = to.y === card.y ? ['right', 'left'] : ['bottom', 'top'];
    edges.push({ id: idOf(`${card.id}-next`), fromNode: card.id, fromSide: side[0], toNode: to.id, toSide: side[1] });
  });
  for (const { card, hrefs } of cards) {
    for (const to of [...new Set(hrefs.map((h) => target.get(h)).filter((t) => t && t !== card.id))]) {
      edges.push({ id: idOf(`${card.id}-to-${to}`), fromNode: card.id, toNode: to, label: 'links to' });
    }
  }
  return { nodes, edges };
}

export const writer = {
  order: 233,
  format: {
    // For Obsidian and the other JSON Canvas tools: the doc as a board of section cards, to plan and review it.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card per section in a grid, groups for parts, edges in reading order and for links between sections', key: 'canvas', ending: 'canvas', mcp: true, options: [], flags: [],
    write: (doc) => canvasJson(toCanvas(doc)),
  },
};
