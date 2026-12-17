// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'obsidian': a doc written back as an Obsidian note, in the forms the import
// reads (from-markdown.js, obsidian-embed.js, footnote-import.js, math-import.js), so a vault
// imported and written again is still a vault:
//   callout          > [!tip]- Title    (- folded, + foldable and open), then its text and body
//   link to x.json   [[x]] or [[x|words]], x.json#a as [[x#a]]
//   block id         a paragraph's or list item's id as a trailing ^id, when a link names it
//   image, video     ![[name|300]], ![[clip.mp4]]; a note embed ![[Note#Heading]]
//   equation         $$ … $$ on lines of their own, $tex$ inline
//   footnote         [^n] markers and [^n]: text lines

import { asList, isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes an Obsidian note. */
export const obsidianOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'obsidian';

// Each tone's Obsidian callout type, as the import reads it back (admonition-import.js toneOf).
const TYPES = { info: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'failure', neutral: 'quote', peace: 'success' };

/**
 * A callout as `> [!type]± Title`, then its text (on the marker's line when it has no title and
 * is one line, as the import reads it back), then each block of its body: `rest`, already written.
 */
export function obsidianCallout(b, ctx, tone, content, rest) {
  const fold = b.collapsed === true ? '-' : b.collapsible === true ? '+' : '';
  const marker = `[!${TYPES[tone] ?? 'note'}]${fold}`;
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  const inline = title === '' && content !== '' && !content.includes('\n');
  const head = title !== '' ? `${marker} ${title}` : inline ? `${marker} ${content}` : marker;
  return quote(paras([head, inline ? '' : content].filter(Boolean).join('\n'), rest));
}

/**
 * A relative link to a doc of the folder, x.json or ./notes/x.json#a, as the note name a wikilink
 * gives it (x, notes/x#a), else null: an address with a scheme, from the root, with a query, or a
 * name a wikilink cannot hold ([ ] | or a line break) stays a Markdown link.
 */
export function noteOf(url) {
  const m = /^(?:\.\/)?([^?#]+)\.json(?:#(.*))?$/s.exec(str(url));
  if (!m || /^[a-z][a-z0-9+.-]*:/i.test(url) || m[1].startsWith('/')) return null;
  let name;
  try {
    name = decodeURIComponent(m[1]) + (m[2] ? `#${decodeURIComponent(m[2])}` : '');
  } catch {
    return null;
  }
  return /^[^[\]|\r\n]+$/.test(name) && name.trim() === name ? name : null;
}

/**
 * A link's written Markdown as a wikilink: `label` its rendered words, `url` its address. [[x]]
 * when the words are the note's name, else [[x|words]]; null when it is no note (noteOf) or its
 * words carry Markdown a wikilink would show as typed.
 */
export function wikiOfLink(label, url) {
  const name = noteOf(url);
  if (name === null || !/^[^[\]|\r\n\\*_`<>]+$/.test(label) || label.trim() !== label) return null;
  return label === name ? `[[${name}]]` : `[[${name}|${label}]]`;
}

// An id Obsidian writes as ^id: letters, digits and -.
const BLOCK_ID = /^[A-Za-z0-9-]+$/;

/**
 * The ids a doc's own links name: a #id or #^id address, a [[#^id]] wikilink, and `extra` (the
 * linkedIds option: ids that other notes link to). Read to a fixed depth, so a deep doc stays quick.
 */
export function linkedIdsOf(blocks, extra = []) {
  const ids = new Set(extra.filter((id) => BLOCK_ID.test(id)));
  const walk = (v, depth) => {
    if (depth > 64 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (typeof v.href === 'string' && v.href.startsWith('#')) ids.add(v.href.slice(1).replace(/^\^/, ''));
    if (v.type === 'wikilink' && typeof v.target === 'string') {
      const m = /^#\^([A-Za-z0-9-]+)$/.exec(v.target.trim());
      if (m) ids.add(m[1]);
    }
    for (const k of Object.keys(v)) walk(v[k], depth + 1);
  };
  walk(blocks, 0);
  return ids;
}

/** ` ^id` after a paragraph or list item `node` whose id is linked (or every id, `all`), else ''.
 * The id is read only for flavor 'obsidian', so no other Markdown reads it. */
export function blockIdOf(ctx, node) {
  const o = ctx.state.obsidian;
  if (!o || !obsidianOf(ctx) || !isMap(node)) return '';
  const id = node.id;
  if (typeof id !== 'string' || !BLOCK_ID.test(id)) return '';
  return o.all || o.ids.has(id) ? ` ^${id}` : '';
}

/** An equation as $$ … $$ lines, or $tex$ inline; null when its TeX holds a $ of its own. */
export function obsidianEquation(b, tex) {
  if (tex.includes('$')) return null;
  return b.display === true ? `$$\n${tex}\n$$` : `$${tex}$`;
}

/** How many notes a doc's top-level footnote blocks hold: the [n] markers written [^n]. */
export const notesOf = (blocks) => blocks.reduce((n, b) => (isMap(b) && b.type === 'footnote' && Array.isArray(b.notes) ? Math.max(n, b.notes.length) : n), 0);

// A line break the import's definition line cannot hold: \n, \r, U+2028, U+2029.
const BREAK = /[\n\r\u2028\u2029]/;

/** A note's text on one line: each run of whitespace holding a line break of any kind one space,
 * other runs kept. One pass over each run, so a long run without a break stays linear. */
const noteLine = (s) => s.replace(/\s+/g, (ws) => (BREAK.test(ws) ? ' ' : ws)).trim();

/** A footnote block as `[^n]: text` lines, the definitions the import reads into one at the end. */
export const obsidianFootnotes = (b) =>
  asList(b.notes)
    .map((n, i) => (isMap(n) && str(n.text).trim() !== '' ? `[^${i + 1}]: ${noteLine(str(n.text))}` : ''))
    .filter(Boolean)
    .join('\n');
