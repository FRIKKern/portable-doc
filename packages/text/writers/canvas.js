// SPDX-License-Identifier: Apache-2.0
// render --format canvas: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc as an Obsidian JSON Canvas board (JSON Canvas 1.0), to plan and review it at a glance. A card (text
// node) per section, cut before each heading of the highest level used more than once (else the highest
// used); a doc with more than one level-one heading is cut into parts first, each a group labelled with its
// heading. A card is its blocks as the Markdown writer writes them, cut past 1,500 characters with "…" and a
// notice, coloured by its first callout's tone. Cards sit on a grid of 3 columns (x = col × 460, y = row ×
// 420, 400 wide, 200 to 600 high by their lines); a row starts on the first grid row clear of the one above,
// and a part on a row of its own, so nothing overlaps. Each image is a file node under its card. Edges join
// each card to the next in reading order, and "links to" edges join a card to the cards its #anchor links
// name. Ids are the section anchors render --heading-ids writes, the same on every run. Card text keeps the
// Markdown writer's escapes and every string is written by JSON.stringify, so { } < > " stay text. Nothing
// is fetched or read. Render-only: a board cuts long sections, and the keep tests want every word.
import { toMarkdown, toPlainText } from '../index.js';
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { numberText } from '../number-text.js';
import { isHeading, levelOf } from '../section.js';
import { isMap, nonblank, str } from '../util.js';

const [COLUMNS, STEP_X, STEP_Y, WIDTH, GAP, PAD] = [3, 460, 420, 400, 20, 40];
const [MIN_HEIGHT, MAX_HEIGHT, LINE, CHARS, IMAGE_HEIGHT] = [200, 600, 24, 48, 240];
const CUT_AT = 1500;
const COLORS = { warning: '2', success: '4', info: '5', danger: '1' };
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Each map under `x` in document order, `x` too; a loop, not recursion, so any depth is safe. */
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

// An anchor as a #link names it: percent-decoded, or as written where a stray % is no escape.
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const plain = (h) => toPlainText([h]).replace(/\s+/g, ' ').trim();

/** Each heading's anchor, nested ones too, as render --heading-ids writes it: its id, else its slug, -2, -3 for a repeat. */
function anchorsOf(blocks) {
  const [seen, next, out] = [new Set(), new Map(), new Map()];
  eachMap(blocks, (h) => {
    if (!isHeading(h) || out.has(h)) return;
    const base = nonblank(h.id) || slug(plain(h)) || 'section';
    let [id, n] = [base, next.get(base) ?? 2];
    while (seen.has(id)) id = `${base}-${n++}`;
    next.set(base, n);
    seen.add(id);
    out.set(h, id);
  });
  return out;
}

/** The level a run of blocks is cut at: the highest used more than once, else the highest used; 0 for none. */
function levelIn(blocks) {
  const count = new Map();
  for (const b of blocks) if (isHeading(b)) count.set(levelOf(b), (count.get(levelOf(b)) ?? 0) + 1);
  const levels = [...count.keys()].sort((a, b) => a - b);
  return levels.find((l) => count.get(l) > 1) ?? levels[0] ?? 0;
}

/** `blocks` cut before each heading at `level` or higher. */
function runs(blocks, level) {
  const out = [];
  for (const b of blocks) {
    if (!out.length || (isHeading(b) && levelOf(b) <= level)) out.push([]);
    out.at(-1).push(b);
  }
  return out;
}

/** Card Markdown past CUT_AT characters cut at a word, with "…", an open fence closed, and a notice. */
function clip(md) {
  if (md.length <= CUT_AT) return md;
  let s = md.slice(0, CUT_AT).replace(/[\uD800-\uDBFF]$/, '');
  const space = s.search(/\s\S*$/);
  if (space > CUT_AT - 200) s = s.slice(0, space);
  let open = '';
  for (const line of s.split('\n')) {
    const m = FENCE.exec(line);
    if (!open && m) open = m[1];
    else if (open && line.trim().startsWith(open) && line.trim().replace(/[`~]/g, '') === '') open = '';
  }
  return `${s.trimEnd()}…${open ? `\n${open}` : ''}\n\n*Cut at 1,500 of ${numberText(md.length)} characters: render --format markdown writes the whole section.*`;
}

/** A card's height: 24 a line, a line every 48 characters, from 200 to 600. */
function heightOf(text) {
  let lines = 0;
  for (const line of text.split('\n')) lines += Math.max(1, Math.ceil(line.length / CHARS));
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, 40 + lines * LINE));
}

/** An image's node: a link for an http address, a file for a path inside the canvas's folder, else none. */
function imageNode(src) {
  if (/^https?:\/\//i.test(src)) return { type: 'link', url: src };
  const path = src.replace(/^\.\//, '');
  const inFolder = path !== '' && !/[\x00-\x1f\x7f]/.test(path) && !/^[a-z][a-z0-9+.-]*:/i.test(path) && !/^[/\\~]/.test(path) && !/(^|[/\\])\.\.([/\\]|$)/.test(path);
  return inFolder ? { type: 'file', file: path } : null;
}

/** The doc as a JSON Canvas board, by the rules above. */
function toCanvas(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const anchors = anchorsOf(blocks);
  const used = new Set(anchors.values());
  const unique = (base) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  // The chunks a grid row starts afresh for: the cards before the first part, then each part's.
  const chunks = [];
  const cardsOf = (list, fallback) =>
    runs(list, levelIn(list)).flatMap((run) => {
      // An empty code block says nothing on a card: left out, so it makes no card of its own.
      const text = toMarkdown(run.filter((b) => !(str(b?.type) === 'code' && nonblank(b.value) === ''))).trimEnd();
      if (text === '') return [];
      const id = isHeading(run[0]) ? anchors.get(run[0]) : unique(fallback);
      const card = { id, type: 'text', text: clip(text), x: 0, y: 0, width: WIDTH, height: 0, run, images: [], links: [] };
      card.height = heightOf(card.text);
      eachMap(run, (m) => {
        if (str(m.type) === 'callout' && !card.color && Object.hasOwn(COLORS, calloutTone(m.tone))) card.color = COLORS[calloutTone(m.tone)];
        const image = str(m.type) === 'image' && nonblank(m.src) ? imageNode(nonblank(m.src)) : null;
        if (image) card.images.push({ id: unique(`${id}-image`), ...image, x: 0, y: 0, width: WIDTH, height: IMAGE_HEIGHT });
        if (typeof m.href === 'string' && m.href.startsWith('#') && m.href.length > 1) card.links.push(m.href.slice(1));
      });
      return [card];
    });
  const parts = blocks.filter((b) => isHeading(b) && levelOf(b) === 1).length > 1 ? runs(blocks, 1) : [blocks];
  for (const part of parts) {
    const head = parts.length > 1 && isHeading(part[0]) ? part[0] : null;
    const cards = cardsOf(head ? part.slice(1) : part, head ? `${anchors.get(head)}-intro` : 'intro');
    if (head && cards.length === 0) chunks.push({ group: null, cards: cardsOf([head], 'part') });
    else if (cards.length) chunks.push({ group: head ? { id: unique(`${anchors.get(head)}-part`), type: 'group', label: plain(head) } : null, cards });
  }

  // The grid: each chunk from a row of its own, each row clear of the one above.
  let free = null;
  for (const { group, cards } of chunks) {
    const pad = group ? PAD : 0;
    let bottom = 0;
    let right = 0;
    let top = 0;
    cards.forEach((card, i) => {
      if (i % COLUMNS === 0) top = Math.ceil((i === 0 ? (free === null ? 0 : free + pad) : bottom + GAP) / STEP_Y) * STEP_Y;
      if (i === 0) bottom = top;
      card.x = (i % COLUMNS) * STEP_X;
      card.y = top;
      let end = top + card.height;
      for (const image of card.images) {
        image.x = card.x;
        image.y = end + GAP;
        end = image.y + image.height;
      }
      bottom = Math.max(bottom, end);
      right = Math.max(right, card.x + WIDTH);
    });
    if (group) Object.assign(group, { x: -PAD, y: cards[0].y - PAD, width: right + 2 * PAD, height: bottom - cards[0].y + 2 * PAD });
    free = bottom + pad + GAP;
  }

  const cards = chunks.flatMap((c) => c.cards);
  const nodes = chunks.flatMap((c) => (c.group ? [c.group] : []));
  for (const card of cards) {
    const { id, type, text, x, y, width, height, color } = card;
    nodes.push({ id, type, text, x, y, width, height, ...(color ? { color } : {}) });
    for (const image of card.images) nodes.push(image);
  }
  const edges = [];
  for (let i = 1; i < cards.length; i++) {
    const [a, b] = [cards[i - 1], cards[i]];
    const across = a.y === b.y;
    edges.push({ id: unique(`${a.id}-next`), fromNode: a.id, fromSide: across ? 'right' : 'bottom', toNode: b.id, toSide: across ? 'left' : 'top' });
  }
  // A heading's card: the card whose blocks hold it.
  const owner = new Map();
  for (const card of cards) eachMap(card.run, (m) => anchors.has(m) && owner.set(anchors.get(m), card.id));
  for (const card of cards) {
    const to = new Set();
    for (const href of card.links) {
      const target = owner.get(decoded(href)) ?? owner.get(href);
      if (!target || target === card.id || to.has(target)) continue;
      to.add(target);
      edges.push({ id: unique(`${card.id}-links-${target}`), fromNode: card.id, toNode: target, label: 'links to' });
    }
  }
  return `${JSON.stringify({ nodes, edges }, null, '\t')}\n`;
}

export const writer = {
  order: 239,
  format: {
    // Not on MCP yet: its convert row joins the MCP README's generated tools block first, where canvas is already an import format.
    name: 'canvas', writer: '@portable-doc/text toCanvas', about: 'an Obsidian JSON Canvas board: a card for each section on a grid of three columns, linked in reading order and to the sections it links to', key: 'canvas', ending: 'canvas', mcp: false, options: [], flags: [],
    write: (doc) => toCanvas(doc),
  },
};
