// SPDX-License-Identifier: Apache-2.0
// Logseq and Roam pages, the Markdown their exports write: every block a "- " bullet nested by
// indent, page properties as key:: value lines at the top, a block's id:: under it, ((uuid))
// references to a block, [[Page]] and #[[Long page]] links and TODO / DONE markers. Read as
// plain Markdown a page is one deep list; here it is rewritten as the Markdown it means first
// (top-level bullets as paragraphs, # or heading:: bullets as headings, the bullets under a
// paragraph a list) and read by readMarkdown, so every Markdown rule (wikilinks, #tags, block
// ids, checklists, code) is the one import uses.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';

const PROP = /^([A-Za-z][\w-]*):: ?(.*)$/;
const BULLET = /^([ \t]*)-(?:[ \t]+(.*))?$/;
const FENCE = /^(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})[ \t]+(.*)$/;
const MARKER = /^(?:\{\{\[\[(TODO|DONE)\]\]\}\}|\{\{(TODO|DONE)\}\}|(TODO|DOING|NOW|LATER|WAITING|DONE)(?=[ \t]|$))[ \t]*/;
const REF = /\{\{embed \(\(([A-Za-z0-9-]+)\)\)\}\}|\(\(([A-Za-z0-9-]+)\)\)/g;
// What only an outliner page writes: a property line, a ((block ref)), #[[a tag]], a task marker, a tab-indented bullet.
const SIGN = /^[ \t]*(?:-[ \t]+)?[A-Za-z][\w-]*:: |\(\([A-Za-z0-9-]{6,}\)\)|#\[\[|^[ \t]*-[ \t]+(?:TODO|DONE|LATER|NOW|DOING)[ \t]|\{\{\[\[(?:TODO|DONE)\]\]\}\}|^\t+-[ \t]/m;
// Block properties the outliner keeps for itself: read (id, heading) or dropped, never words.
const OWN = new Set(['id', 'heading', 'collapsed']);
const WORDS = 6;

const lines = (text) => (typeof text === 'string' ? text : '').replace(/\r\n?/g, '\n').split('\n');
const width = (indent) => [...indent].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);

/** True when `text` reads as an outliner page: key:: lines lead it, or most of its lines are "- " bullets and one shows an outliner's sign. */
export function isOutliner(text) {
  const all = lines(text);
  const first = all.find((l) => l.trim() !== '');
  if (first === undefined) return false;
  if (PROP.test(first)) return true;
  let bullets = 0;
  let other = 0;
  let fence = false;
  for (const line of all) {
    const t = line.trim();
    if (FENCE.test(t.replace(/^-[ \t]+/, ''))) fence = !fence;
    if (fence || t === '' || PROP.test(t)) continue;
    if (BULLET.test(line)) bullets++;
    else other++;
  }
  return BULLET.test(first) && bullets >= 2 * other && SIGN.test(all.join('\n'));
}

// Drop up to `cols` columns of leading space and tabs.
function strip(line, cols) {
  let i = 0;
  let n = 0;
  while (i < line.length && n < cols && (line[i] === ' ' || line[i] === '\t')) n += line[i++] === '\t' ? 4 : 1;
  return line.slice(i);
}

// The page as a tree of bullets, { col, lines, children }, each line after the first as written;
// text outside any bullet a { raw } node. A fence's lines stay with the bullet that opens it.
function outline(all) {
  const root = { col: -1, lines: [], children: [] };
  const stack = [root];
  let fence = null;
  for (const line of all) {
    const top = stack.at(-1);
    if (fence) {
      top.lines.push(line);
      if (line.trim().startsWith(fence) && line.trim().replace(/[`~]/g, '') === '') fence = null;
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      const col = width(b[1]);
      while (stack.length > 1 && stack.at(-1).col >= col) stack.pop();
      const node = { col, lines: [b[2] ?? ''], children: [] };
      stack.at(-1).children.push(node);
      stack.push(node);
      fence = FENCE.exec(node.lines[0].trim())?.[1] ?? null;
      continue;
    }
    if (top === root) {
      const last = root.children.at(-1);
      if (last?.raw) last.lines.push(line);
      else if (line.trim() !== '') root.children.push({ raw: true, lines: [line], children: [] });
      continue;
    }
    top.lines.push(line);
    fence = FENCE.exec(strip(line, top.col + 2).trim())?.[1] ?? null;
  }
  return root.children;
}

// A bullet's body: its text lines (properties taken out, outside fences), id, heading level and task.
function body(node) {
  const text = [];
  let id;
  let heading;
  let fence = false;
  node.lines.forEach((raw, i) => {
    const line = i ? strip(raw, node.col + 2) : raw;
    if (FENCE.test(line.trim())) fence = !fence;
    const p = fence ? null : PROP.exec(line.trim());
    const key = p?.[1].toLowerCase();
    if (key === 'id') id = p[2].trim();
    else if (key === 'heading') heading = /^[1-6]$/.test(p[2].trim()) ? Number(p[2].trim()) : p[2].trim() === 'true' ? 0 : heading;
    if (!OWN.has(key)) text.push(line.replace(/[ \t]+$/, ''));
  });
  while (text.length && text.at(-1) === '') text.pop();
  const m = MARKER.exec(text[0] ?? '');
  const mark = m && (m[1] ?? m[2] ?? m[3]);
  if (mark) text[0] = text[0].slice(m[0].length);
  const h = HEADING.exec(text[0] ?? '');
  if (h && !mark) {
    heading = h[1].length;
    text[0] = h[2];
  }
  return { text, id: /^[A-Za-z0-9-]+$/.test(id ?? '') ? id : undefined, heading, task: mark ? (mark === 'DONE' ? 'x' : ' ') : undefined };
}

// Each bullet's body and kind: a heading or paragraph at the top (an id there is kept), a task, or a list item.
function classify(nodes, top, refs) {
  for (const node of nodes) {
    if (node.raw) continue;
    node.body = body(node);
    const { text, id, heading, task } = node.body;
    node.kind = heading !== undefined && top ? 'heading' : task !== undefined && top ? 'task' : top ? 'paragraph' : 'item';
    const anchored = (node.kind === 'heading' || node.kind === 'paragraph') && text[0] !== '' && !FENCE.test(text[0] ?? '');
    if (id) refs.set(id, { words: wordsOf(text[0] ?? ''), anchored });
    classify(node.children, node.kind === 'heading', refs);
  }
}

// A block's first words for the link that points at it: its first line without marks or brackets.
const wordsOf = (line) => line.replace(REF, '').replace(/[[\]#*_~`\\]/g, '').split(/\s+/).filter(Boolean).slice(0, WORDS).join(' ');

// A line with ((refs)) as #links (the words when the block keeps no id) and #[[Long page]] as [[Long page]]; code spans kept.
function inline(line, refs) {
  return line
    .split(/(`+[^`]*`+)/)
    .map((part, i) => {
      if (i % 2) return part;
      return part.replace(/#\[\[([^[\]\n]+)\]\]/g, '[[$1]]').replace(REF, (all, embed, ref) => {
        const to = refs.get(embed ?? ref);
        if (!to) return all;
        const words = to.words || (embed ?? ref);
        return to.anchored ? `[${words}](#${embed ?? ref})` : words;
      });
    })
    .join('');
}

// Lines of text as Markdown, refs read, outside fences; the id as an Obsidian ^id at the end of
// the run of text the block opens with (none when it opens with a fence or a blank line).
function prose(text, refs, id = undefined) {
  let fence = false;
  let run = -1;
  while (id && run + 1 < text.length && text[run + 1].trim() !== '' && !FENCE.test(text[run + 1].trim())) run++;
  return text.map((line, i) => {
    const edge = FENCE.test(line.trim());
    if (edge) fence = !fence;
    const out = fence || edge ? line : inline(line, refs);
    return i === run ? `${out} ^${id}` : out;
  });
}

// Bullets under a paragraph or task: a Markdown list, two spaces a level.
function list(nodes, depth, refs, out) {
  const pad = '  '.repeat(depth);
  for (const node of nodes) {
    const { text, task } = node.body;
    const [first = '', ...rest] = prose(text, refs);
    out.push(`${pad}- ${task === undefined ? '' : `[${task}] `}${first}`);
    for (const line of rest) out.push(line === '' ? '' : `${pad}  ${line}`);
    list(node.children, depth + 1, refs, out);
  }
}

// `lines` and a blank line after them onto `out`, a line at a time (a spread of many would overflow the stack).
function add(out, lines) {
  for (const line of lines) out.push(line);
  out.push('');
}

// Top-level bullets (and those under a heading) as headings, paragraphs and checklists.
function blocks(nodes, level, refs, out) {
  nodes.forEach((node, i) => {
    if (node.raw) {
      add(out, node.lines.map((l) => inline(l, refs)));
      return;
    }
    const { text, id, heading } = node.body;
    if (node.kind === 'task') {
      const [first = '', ...rest] = prose(text, refs);
      out.push(`- [${node.body.task}] ${first}`);
      for (const line of rest) out.push(line === '' ? '' : `  ${line}`);
      list(node.children, 1, refs, out);
      if (nodes[i + 1]?.kind !== 'task') out.push('');
      return;
    }
    if (node.kind === 'heading') {
      const n = Math.min(6, heading || level + 1);
      const [first = '', ...rest] = prose(text, refs);
      out.push(`${'#'.repeat(n)} ${first}${id && text[0] ? ` ^${id}` : ''}`, '');
      if (rest.some((l) => l.trim() !== '')) add(out, rest);
      blocks(node.children, n, refs, out);
      return;
    }
    if (text.some((l) => l.trim() !== '')) add(out, prose(text, refs, id));
    if (node.children.length) {
      list(node.children, 0, refs, out);
      out.push('');
    }
  });
}

// A property's value as a list: comma separated, [[ ]] and # taken off.
const listOf = (value) => value.split(',').map((v) => v.trim().replace(/^#/, '').replace(/^\[\[(.*)\]\]$/, '$1').trim()).filter(Boolean);
const META = { title: 'title', tags: 'tags', alias: 'aliases', aliases: 'aliases' };

// The page's leading key:: lines (or a first bullet of nothing else) as { title, meta }, and the lines after them.
function pageProperties(all) {
  let i = 0;
  while (i < all.length && all[i].trim() === '') i++;
  let at = i;
  let bulleted = false;
  const props = [];
  for (; at < all.length; at++) {
    const line = all[at].trim();
    const head = !props.length && at === i ? /^-[ \t]+(.*)$/.exec(line) : null;
    const p = PROP.exec(head ? head[1] : bulleted ? line : all[at]);
    if (!p) break;
    if (head) bulleted = true;
    props.push(p);
  }
  // A bullet of properties followed by more of its own lines is a block, not the page's.
  if (bulleted && at < all.length && all[at].trim() !== '' && !BULLET.test(all[at])) return { keys: {}, rest: all };
  const keys = {};
  for (const [, name, value] of props) {
    const key = name.toLowerCase();
    if (OWN.has(key) || value.trim() === '') continue;
    const field = META[key] ?? name;
    keys[field] = field === 'tags' || field === 'aliases' ? listOf(value) : field === 'title' ? value.trim() : value.trim().replace(/\[\[([^[\]]+)\]\]/g, '$1');
  }
  return { keys, rest: all.slice(at) };
}

/** A Logseq or Roam page as the Markdown it means, and its page properties as `keys` (title, tags, aliases, others as written). */
export function outlinerMarkdown(text) {
  const { keys, rest } = pageProperties(lines(text));
  const tree = outline(rest);
  const refs = new Map();
  classify(tree, true, refs);
  const out = [];
  blocks(tree, 1, refs, out);
  return { markdown: `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`, keys };
}

/**
 * A Logseq or Roam page as { doc, notices }: its page properties as the title and meta (title::,
 * tags:: and alias:: as title, meta.tags and meta.aliases), its bullets as headings, paragraphs,
 * lists and checklists, read as readMarkdown reads the Markdown outlinerMarkdown writes (notices'
 * lines are that Markdown's). Never throws.
 */
export function fromOutliner(text) {
  let keys = {};
  let read;
  try {
    const page = outlinerMarkdown(text);
    read = readMarkdown(page.markdown);
    // Front matter a page also has (YAML ahead of the bullets) adds to its properties.
    keys = { ...read.front?.keys, ...page.keys };
  } catch {
    read = readMarkdown(typeof text === 'string' ? text : '');
  }
  const { title, ...meta } = keys;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { doc, notices: read.notices };
}
