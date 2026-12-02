// SPDX-License-Identifier: Apache-2.0
// A Logseq or Roam page as a doc. Such a page is an outline of "- " bullets; read as plain
// Markdown it is one deep list. Here the outline is first written as the Markdown it means, each
// line keeping the page line it came from, then read as Markdown is: top-level bullets are
// paragraphs, # or heading:: bullets headings (their children read as top-level), TODO and DONE
// bullets checklist items, a paragraph's children a list. Leading key:: lines are the doc's title
// and meta. id:: on a paragraph or heading is its id (as Obsidian's ^name), and ((id)) a #link to
// it with its first words. [[Page]] and #tag read by the Obsidian rules; #[[Long page]] a wikilink.

import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';
import { IMPORT_FELL_BACK } from './from-markdown.js';

const PROP = /^([A-Za-z][\w-]*):: ?(.*)$/;
const BULLET = /^([ \t]*)-(?: (.*))?$/;
const FENCE = /^\s*(?:```|~~~)/;
const MARKER = /^(?:(TODO|DOING|NOW|LATER|WAITING)|(DONE)|\{\{\[\[(TODO)\]\]\}\}|\{\{\[\[(DONE)\]\]\}\}) +/;
const HEADING = /^(#{1,6}) +/;
const REF = /\(\(([A-Za-z0-9_-]+)\)\)/g;
const ID = /^[A-Za-z0-9-]+$/;
// Lines a note writes only as an outliner page: a key:: value line, a ((block ref)), a #[[tag]], a tab-indented bullet.
const SIGN = /^\s*(?:- )?[A-Za-z][\w-]*:: |\(\([A-Za-z0-9_-]{6,}\)\)|#\[\[|^\t+- /;

const cols = (ws) => [...ws].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
// `raw` with up to `n` columns of leading space taken off.
function dedent(raw, n) {
  let i = 0;
  for (let w = 0; i < raw.length && w < n && (raw[i] === ' ' || raw[i] === '\t'); i++) w += raw[i] === '\t' ? 4 : 1;
  return raw.slice(i);
}

/** Whether `text` reads as an outliner page: key:: lines lead it, or most lines are "- " bullets and one line is an outliner's own. */
export function looksOutliner(text) {
  const lines = (typeof text === 'string' ? text : '').replace(/\r\n?/g, '\n').split('\n');
  const first = lines.find((l) => l.trim() !== '');
  if (first !== undefined && PROP.test(first)) return true;
  let bullets = 0;
  let other = 0;
  let sign = false;
  let fence = false;
  for (const line of lines) {
    if (FENCE.test(line)) fence = !fence;
    if (fence || line.trim() === '') continue;
    if (BULLET.test(line)) bullets++;
    else if (!/^[ \t]/.test(line)) other++;
    sign ||= SIGN.test(line);
  }
  return sign && bullets > other;
}

// The page's leading key:: lines as { title?, tags?, aliases?, ...meta }; tags:: and alias:: as lists of names.
function pageKeys(props) {
  const keys = {};
  const names = (v) => v.split(',').map((s) => s.trim().replace(/^#/, '').replace(/^\[\[(.*)\]\]$/, '$1').trim()).filter(Boolean);
  for (const [k, v] of props) {
    const key = k.toLowerCase();
    if (v.trim() === '' || key === 'collapsed') continue;
    if (key === 'tags' || key === 'alias') keys[key === 'tags' ? 'tags' : 'aliases'] = names(v);
    else keys[key === 'title' ? 'title' : k] = v.trim();
  }
  return keys;
}

// The bullets from line `start` as a tree of { width, body: [{ text, line }], props, children }.
// A bullet's other lines (dedented past its "- ") are its body; key:: lines there are its props,
// collapsed:: dropped. Lines before the first bullet are kept as written, as `lead`.
function parse(lines, start) {
  const root = { width: -1, children: [] };
  const stack = [root];
  const lead = [];
  let node = null;
  let fence = false;
  for (let i = start; i < lines.length; i++) {
    const m = fence ? null : BULLET.exec(lines[i]);
    if (m) {
      const width = cols(m[1]);
      while (stack.at(-1).width >= width) stack.pop();
      node = { width, body: [{ text: m[2] ?? '', line: i + 1 }], props: {}, children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
      if (FENCE.test(m[2] ?? '')) fence = true;
      continue;
    }
    const text = node ? dedent(lines[i], node.width + 2) : lines[i];
    if (node && !fence && text.trim() === '') continue; // blank lines between bullets end nothing
    if (FENCE.test(text)) fence = !fence;
    else if (!fence && node && PROP.test(text.trim())) {
      const [, key, value] = PROP.exec(text.trim());
      const k = key.toLowerCase();
      if (k === 'id' || k === 'heading' || k === 'collapsed') {
        node.props[k] = value.trim();
        continue;
      }
    }
    (node ? node.body : lead).push({ text, line: i + 1 });
  }
  return { nodes: root.children, lead };
}

// A bullet's kind: { heading: level } | { task: checked } | {}, and its first line without the marker.
function kindOf(node) {
  const first = node.body[0].text;
  const h = HEADING.exec(first);
  if (h) return { heading: h[1].length, first: first.slice(h[0].length) };
  if (node.props.heading && node.props.heading !== 'false') return { heading: Math.min(6, Number(node.props.heading) || 2), first };
  const t = MARKER.exec(first);
  if (t) return { task: Boolean(t[2] ?? t[4]), first: first.slice(t[0].length) };
  return { first };
}

const hasFence = (node) => node.body.some((b) => FENCE.test(b.text));
const empty = (node) => node.body.every((b) => b.text.trim() === '') && !node.children.length;

// Each id:: as { words, placed }: placed when its bullet reads as a paragraph or heading, the only blocks Markdown gives an id.
function collectIds(nodes, top, ids) {
  for (const node of nodes) {
    const kind = kindOf(node);
    const placed = top && kind.task === undefined && (kind.heading || !hasFence(node));
    if (ID.test(node.props.id ?? '') && !ids.has(node.props.id)) {
      const words = kind.first.replace(REF, '').replace(/[[\]()#*_`~\\<>|^]/g, '').trim().split(/\s+/).slice(0, 6).join(' ');
      ids.set(node.props.id, { words: words || node.props.id, placed });
    }
    collectIds(node.children, top && Boolean(kind.heading), ids);
  }
}

// A line's outliner marks as Markdown: #[[Long page]] a wikilink, ((id)) a #link (its words alone when the id has no block).
const rewrite = (text, ids) =>
  text.replace(/#\[\[([^[\]\n]+)\]\]/g, '[[$1]]').replace(REF, (all, id) => {
    const target = ids.get(id);
    if (!target) return all;
    return target.placed ? `[${target.words}](#${id})` : target.words;
  });

function emitList(nodes, depth, ids, out) {
  const pad = '  '.repeat(depth);
  for (const node of nodes) {
    if (empty(node)) continue;
    const kind = kindOf(node);
    const bullet = kind.task === undefined ? '- ' : `- [${kind.task ? 'x' : ' '}] `;
    out.push({ text: `${pad}${bullet}${rewrite(kind.first, ids)}`, line: node.body[0].line });
    for (const b of node.body.slice(1)) out.push({ text: b.text === '' ? '' : `${pad}  ${rewrite(b.text, ids)}`, line: b.line });
    emitList(node.children, depth + 1, ids, out);
  }
}

function emitTop(nodes, ids, out) {
  const blank = () => out.push({ text: '', line: out.at(-1)?.line ?? 1 });
  let wasTask = false;
  for (const node of nodes) {
    if (empty(node)) continue;
    const kind = kindOf(node);
    const task = kind.task !== undefined;
    if (out.length && !(task && wasTask)) blank();
    wasTask = task;
    if (task) {
      emitList([node], 0, ids, out);
      continue;
    }
    const id = ids.get(node.props.id)?.placed ? ` ^${node.props.id}` : '';
    const lines = [kind.first, ...node.body.slice(1).map((b) => b.text)];
    const at = node.body.map((b) => b.line);
    if (kind.heading) {
      out.push({ text: `${'#'.repeat(kind.heading)} ${rewrite(lines.join(' ').trim(), ids)}${id}`, line: at[0] });
      emitTop(node.children, ids, out);
      wasTask = false;
      continue;
    }
    let fence = false;
    lines.forEach((text, i) => {
      out.push({ text: fence || FENCE.test(text) ? text : rewrite(text, ids), line: at[i] });
      if (FENCE.test(text)) fence = !fence;
    });
    if (id) out.at(-1).text += id;
    if (node.children.length) {
      blank();
      emitList(node.children, 0, ids, out);
    }
  }
}

/** An outliner page as { markdown, from, keys, lines }: `from[i]` the page line (from 1) of Markdown line i + 1; `keys` its leading key:: lines' and front matter's, `lines` how many lines they take. */
export function outlinerMarkdown(page) {
  const text = (typeof page === 'string' ? page : '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const front = frontMatter(text);
  let start = front.keys ? front.lines : 0;
  const props = [];
  while (start < lines.length && (lines[start].trim() === '' || PROP.test(lines[start]))) {
    const m = PROP.exec(lines[start++]);
    if (m) props.push([m[1], m[2]]);
  }
  const { nodes, lead } = parse(lines, start);
  // Older Logseq pages keep the page's properties in a first bullet of key:: lines only.
  if (!props.length && !lead.length && nodes[0] && !nodes[0].children.length && nodes[0].body.every((b) => PROP.test(b.text.trim()))) {
    for (const b of nodes.shift().body) {
      const m = PROP.exec(b.text.trim());
      props.push([m[1], m[2]]);
    }
  }
  const ids = new Map();
  collectIds(nodes, true, ids);
  const out = [...lead];
  emitTop(nodes, ids, out);
  return { markdown: `${out.map((o) => o.text).join('\n')}\n`, from: out.map((o) => o.line), keys: { ...(front.keys ?? {}), ...pageKeys(props) }, lines: start };
}

/** An outliner page as readMarkdown's { blocks, notices, work, front? }, notices at the page's own lines; front.keys from its key:: lines. Never throws. */
export function readOutliner(page, limits) {
  let made;
  try {
    made = outlinerMarkdown(page);
  } catch {
    return readMarkdown(page, limits);
  }
  const read = readMarkdown(made.markdown, limits);
  if (read.notices.some((n) => n.code === IMPORT_FELL_BACK)) return readMarkdown(page, limits);
  const notices = read.notices.map((n) => (typeof n.line === 'number' && made.from[n.line - 1] ? { ...n, line: made.from[n.line - 1] } : n));
  const front = Object.keys(made.keys).length ? { front: { lines: made.lines, keys: made.keys } } : read.front ? { front: read.front } : {};
  return { ...read, notices, ...front };
}
