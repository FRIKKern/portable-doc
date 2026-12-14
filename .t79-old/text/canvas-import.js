// SPDX-License-Identifier: Apache-2.0
// fromCanvas: an Obsidian JSON Canvas board (.canvas, JSON Canvas 1.0) as a doc. Its nodes:
//   group   a heading (its label) over the nodes whose box lies inside it; a group inside one is a level down
//   text    its Markdown, read by readMarkdown on the import's meter
//   file    a link to the path, a .md or .canvas as the .json the vault import writes; an image an image block
//   link    a link to its url (safeUrl)
// The nodes inside no group come first, under no heading; each set goes top to bottom, then left to right. The
// edges are a last Connections list, "from words → to words: label". Colours, sides and ends are dropped.
// The JSON's text, each node, each containment test, each text node's Markdown and each edge are charged to
// the import's work meter (import-work.js); where it runs out the words of the rest are one paragraph, with the
// budget notice. A file node is never read, a path that leaves the canvas's folder stays words, and nothing
// is fetched.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

/** The work a node costs over the JSON's text: checked, sorted, placed and made a block. */
export const NODE_WORK = 256;
/** The work of one text node's Markdown read over its bytes: the parser's set-up, so many tiny cards are cut too. */
export const TEXT_WORK = 4096;
/** The work of one edge over its words. */
export const EDGE_WORK = 64;
const TEST_WORK = 8;
const WORDS = 80;
const TYPES = new Set(['text', 'file', 'link', 'group']);
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const NOTE = /\.(?:md|canvas)$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a JSON Canvas file: ${message}` } });
// A path inside the canvas's folder: no scheme, not from / \ or ~, no .. step.
const inFolder = (p) => p !== '' && !/[\x00-\x1f]/.test(p) && !/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[/\\~]/.test(p) && !/(^|[/\\])\.\.([/\\]|$)/.test(p);
const inside = (a, g) => a.x >= g.x && a.y >= g.y && a.x + a.width <= g.x + g.width && a.y + a.height <= g.y + g.height;
const byPlace = (a, b) => a.n.y - b.n.y || a.n.x - b.n.x || a.k - b.k;
// All of a node's words, for the paragraph past the budget.
const allWords = (n) => (isObject(n) ? [n.label, n.text, n.file, n.url].map(str).filter(Boolean).join(' ') : '');
// A node's words in a connection: its first line, at most WORDS characters, with no * or ` and no list, quote or heading mark.
function short(node) {
  const { n } = node;
  const s = (n.type === 'file' ? str(n.file).replace(/^.*[/\\]/, '').replace(NOTE, '') : str(n.label) || str(n.text) || str(n.url)).trimStart();
  const end = s.indexOf('\n');
  const line = (end === -1 ? s : s.slice(0, end)).slice(0, WORDS * 2).replace(/^(?:[#>*+-]+\s*)+/, '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim() || n.id;
  return line.length > WORDS ? `${line.slice(0, WORDS - 1)}…` : line;
}

/** A file node as a block: an image inside the folder, else a link to its path (a note's .json), else its words. */
function fileBlock(path) {
  if (!inFolder(path)) return { type: 'paragraph', content: t(path) };
  if (IMAGE.test(path) && safeImageUrl(path) === path) return { type: 'image', src: path };
  const href = safeUrl(`./${encodeURI(path.replace(/\\/g, '/').replace(NOTE, '.json'))}`);
  const words = path.replace(/^.*[/\\]/, '').replace(NOTE, '');
  return { type: 'paragraph', content: href ? [{ type: 'link', href, children: t(words) }] : t(path) };
}

/**
 * An Obsidian JSON Canvas (.canvas) as { doc, notices }, by the rules above; `title` the doc's title (the file
 * name). Text that is not a JSON object with a nodes or an edges list, or a node with no id, known type and
 * box, gives { doc: null, notices: [], failure: { kind: 'usage', message } }. `limits` are readMarkdown's,
 * or the import's meter. Never throws, reads no file and fetches nothing.
 */
export function fromCanvas(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const head = title ? { title } : {};
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) {
    const rest = src.replace(/\s+/g, ' ').trim();
    return { doc: importMeta({ ...head, blocks: rest ? [{ type: 'paragraph', content: t(rest) }] : [] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  }
  if (src.trim() === '') return { doc: importMeta({ ...head, blocks: [] }), notices: [] };
  let canvas;
  try {
    canvas = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  const list = (key) => (isObject(canvas) && Object.hasOwn(canvas, key) ? canvas[key] : []);
  if (!isObject(canvas) || !Array.isArray(list('nodes')) || !Array.isArray(list('edges')) || !(Object.hasOwn(canvas, 'nodes') || Object.hasOwn(canvas, 'edges'))) return fail('it needs a nodes or an edges list');

  const blocks = [];
  const notices = [];
  const rest = [];
  const cut = () => meter.over;

  // The nodes, checked, while the budget lasts.
  const nodes = [];
  const byId = new Map();
  const given = list('nodes');
  let k = 0;
  for (; k < given.length && meter.spend(NODE_WORK); k++) {
    const n = given[k];
    if (!isObject(n) || typeof n.id !== 'string' || !TYPES.has(n.type) || ![n.x, n.y, n.width, n.height].every(num)) return fail(`node ${k + 1} needs an id, a type of text, file, link or group, and x, y, width and height`);
    const node = { n, k, kids: [], parent: null };
    nodes.push(node);
    if (!byId.has(n.id)) byId.set(n.id, node);
  }
  for (const n of given.slice(k)) rest.push(allWords(n));

  // Each node's group: the smallest that holds its box. A group is held only by one later in (area, order), so no loop.
  const groups = nodes.filter((node) => node.n.type === 'group').sort((a, b) => a.n.width * a.n.height - b.n.width * b.n.height || a.k - b.k);
  const rank = new Map(groups.map((g, i) => [g, i]));
  let placed = 0;
  find: for (; placed < nodes.length; placed++) {
    const node = nodes[placed];
    for (let i = rank.has(node) ? rank.get(node) + 1 : 0; i < groups.length; i++) {
      if (!meter.spend(TEST_WORK)) break find;
      if (inside(node.n, groups[i].n)) {
        node.parent = groups[i];
        break;
      }
    }
  }
  // Past the budget a node is not placed: it goes in with no group, as does one whose group was not placed.
  const kept = new Set(nodes.slice(0, placed));
  const roots = [];
  for (const node of nodes) (node.parent && kept.has(node.parent) ? node.parent.kids : roots).push(node);

  // The blocks, depth first in reading order; past the budget each node's words go to the rest.
  const stack = [{ list: roots.sort(byPlace), i: 0, depth: 0 }];
  while (stack.length) {
    const top = stack.at(-1);
    if (top.i >= top.list.length) {
      stack.pop();
      continue;
    }
    const { n, kids } = top.list[top.i++];
    if (n.type === 'group') {
      const label = str(n.label).replace(/\s+/g, ' ').trim();
      if (cut()) rest.push(label);
      else if (label) blocks.push({ type: 'heading', level: Math.min(6, top.depth + 1), content: t(label) });
      stack.push({ list: kids.sort(byPlace), i: 0, depth: label ? top.depth + 1 : top.depth });
    } else if (cut() || (n.type === 'text' && !meter.spend(TEXT_WORK))) rest.push(allWords(n));
    else if (n.type === 'text') {
      const read = readMarkdown(str(n.text), meter);
      const at = blocks.length;
      for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
      for (const b of read.blocks) blocks.push(b);
    } else if (n.type === 'file') blocks.push(fileBlock(str(n.file)));
    else {
      const url = str(n.url).trim();
      const href = safeUrl(url);
      blocks.push({ type: 'paragraph', content: href ? [{ type: 'link', href, children: t(url) }] : t(url) });
    }
  }

  // The edges, as a list of connections.
  const items = [];
  const edges = list('edges');
  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e];
    if (!isObject(edge) || typeof edge.fromNode !== 'string' || typeof edge.toNode !== 'string') return fail(`edge ${e + 1} needs a fromNode and a toNode`);
    // Each edge is charged before its ends are looked up, so edges to no node are cut too.
    const live = !cut() && meter.spend(EDGE_WORK);
    const from = byId.get(edge.fromNode);
    const to = byId.get(edge.toNode);
    if (!from || !to) continue;
    const label = str(edge.label).replace(/\s+/g, ' ').trim();
    const line = `${(from.words ??= short(from))} → ${(to.words ??= short(to))}${label ? `: ${label}` : ''}`;
    if (!live || !meter.spend(line.length)) rest.push(line);
    else items.push({ content: t(line) });
  }
  if (items.length) blocks.push({ type: 'heading', level: 1, content: t('Connections') }, { type: 'list', ordered: false, items });

  const words = rest.join(' ').replace(/\s+/g, ' ').trim();
  // One budget notice in all: a text node's read may have given it already.
  const noticed = notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget');
  if (words) blocks.push({ type: 'paragraph', content: t(words) });
  if ((words || cut()) && !noticed) notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, 1, lines()));
  return { doc: importMeta({ ...head, blocks }), notices };
}
