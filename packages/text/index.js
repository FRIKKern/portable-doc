// SPDX-License-Identifier: Apache-2.0
// @portable-doc/text: a PortableDoc document as Markdown or as plain text.

import { MAX_DEPTH, TOO_DEEP, codeSpan, escInline, escLineStart, isMap, listOut, mdUrl, str, wrapText } from './util.js';
import { renderInline } from './inline.js';
import { proseHandlers, unknown } from './blocks-prose.js';
import { layoutHandlers } from './blocks-layout.js';
import { dataHandlers } from './blocks-data.js';
import { appHandlers } from './blocks-apps.js';
import { frontMatterOf, roundTrip } from './round-trip.js';
import { FENCE_TYPES as FENCE_TYPE_SET } from './from-markdown.js';

const HANDLERS = { ...proseHandlers, ...layoutHandlers, ...dataHandlers, ...appHandlers };

/** Every block type (aliases included) with its own text handler. */
export const BLOCK_TYPES = Object.freeze(Object.keys(HANDLERS).sort());
/** The block types a ```portabledoc fence may hold, sorted; the importer's own list. */
export const FENCE_TYPES = Object.freeze([...FENCE_TYPE_SET].sort());

// `state` is shared by the whole render: the embeds being expanded and how many
// have been, so a document that embeds itself, or doubles its embeds level by
// level, stays small. `width` is plain text's line length in terminal cells for prose
// (0: no wrapping); `narrow(n)` is the context for blocks indented n cells.
function makeCtx(md, options, depth, state, width = 0) {
  // Reference links (Markdown) and link notes (plain text): each address its number, the first time it is linked (state.refs).
  const ref = state.refs ? (url) => state.refs.get(url) ?? state.refs.set(url, state.refs.size + 1).get(url) : null;
  const ctx = {
    md,
    options,
    depth,
    state,
    width,
    wrap: (s) => (width ? wrapText(s, width) : s),
    narrow: (n) => (width ? makeCtx(md, options, depth, state, Math.max(width - n, 1)) : ctx),
    inline: (nodes, o) => renderInline(nodes, md, { ...o, ref }),
    text: (s, o) => renderInline(str(s), md, { ...o, ref }),
    // A string as one line that starts a line: escaped so it cannot open a block.
    line: (s) => renderInline(str(s), md, { oneLine: true, lineStart: true, ref }),
    // An already-rendered string placed at a line start.
    start: (s) => (md ? s.replace(/^[^\n]*/, escLineStart) : s),
    list: (items, o) => listOut(md ? items.map((i) => ({ ...i, head: ctx.start(i.head ?? '') })) : items, { ...o, wrap: width }),
    blocks: (list) => renderBlocks(list, makeCtx(md, options, depth + 1, state, width)),
    bold: (t) => (md && t !== '' ? `**${t}**` : t),
    code: (s) => (md ? codeSpan(s) : s),
    url: mdUrl,
    // `label` is already rendered for the mode; `url` already passed safeUrl.
    link: (label, url) => {
      if (md) return `[${label || escInline(url)}]${ref ? `[${ref(url)}]` : `(${mdUrl(url)})`}`;
      if (label === '' || label === url) return url;
      // As inline links: a mailto or tel address equal to the label is not repeated.
      if (url.startsWith('#') || label === url.replace(/^(mailto|tel):/i, '')) return label;
      return ref ? `${label} [${ref(url)}]` : `${label} (${url})`;
    },
  };
  return ctx;
}

function renderBlock(b, ctx) {
  if (!isMap(b)) return '';
  if (ctx.depth >= MAX_DEPTH) return TOO_DEEP;
  const type = str(b.type);
  const handler = Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : unknown;
  try {
    const out = handler(b, ctx);
    return typeof out === 'string' ? out : '';
  } catch {
    return '';
  }
}

const LIST_LINE = /^(?:([-*])|\d{1,9}([.)]))(?: |$)/;
const listKind = (line) => {
  const m = LIST_LINE.exec(line);
  return m ? m[1] ?? m[2] : null;
};
const topLevel = (s) => s.split('\n').filter((l) => l !== '' && !/^\s/.test(l));
const SWAP = { '-': '*', '*': '-', '.': ')', ')': '.' };

/** Two Markdown lists in a row would merge into one: switch the second's marker. */
function separateList(prev, cur) {
  const last = topLevel(prev).at(-1);
  const kind = last === undefined ? null : listKind(last);
  if (kind === null || listKind(cur.split('\n')[0]) !== kind) return cur;
  let inList = true;
  return cur
    .split('\n')
    .map((l) => {
      if (!inList || l === '' || /^\s/.test(l)) return l;
      if (listKind(l) !== kind) return (inList = false), l;
      return /^\d/.test(l) ? l.replace(/^(\d+)[.)]/, `$1${SWAP[kind]}`) : SWAP[kind] + l.slice(1);
    })
    .join('\n');
}

function renderBlocks(list, ctx) {
  if (!Array.isArray(list)) return '';
  const chunks = [];
  for (const b of list) {
    const out = renderBlock(b, ctx).trimEnd().replace(/^\n+/, '');
    if (out === '') continue;
    chunks.push(ctx.md && chunks.length ? separateList(chunks.at(-1), out) : out);
  }
  return chunks.join('\n\n');
}

/** A doc's blocks: the array itself, or `blocks` of an object. */
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Plain text's `width` option: absent, or a whole number of cells from 20 to 1000. */
function widthOf(options) {
  const w = isMap(options) ? options.width : undefined;
  if (w === undefined) return 0;
  if (!Number.isInteger(w) || w < 20 || w > 1000) throw new TypeError('toPlainText: width must be a whole number from 20 to 1000');
  return w;
}

/** Markdown's `headingOffset` option: absent, or a whole number of levels from 0 to 5. */
function headingOffsetOf(options) {
  const n = isMap(options) ? options.headingOffset : undefined;
  if (n === undefined) return 0;
  if (!Number.isInteger(n) || n < 0 || n > 5) throw new TypeError('toMarkdown: headingOffset must be a whole number from 0 to 5');
  return n;
}

/** Markdown's `links` option: absent or 'inline' (false), or 'reference' (true); plain text's 'notes' is ignored. */
function referenceLinksOf(options) {
  const v = isMap(options) ? options.links : undefined;
  if (v === undefined || v === 'inline' || v === 'notes') return false;
  if (v !== 'reference') throw new TypeError("toMarkdown: links must be 'inline' or 'reference'");
  return true;
}

/** Plain text's `links` option: absent or 'inline' (false), or 'notes' (true); Markdown's 'reference' is ignored. */
function linkNotesOf(options) {
  const v = isMap(options) ? options.links : undefined;
  if (v === undefined || v === 'inline' || v === 'reference') return false;
  if (v !== 'notes') throw new TypeError("toPlainText: links must be 'inline' or 'notes'");
  return true;
}

function render(doc, md, options, width = 0, references = false) {
  const blocks = blocksOf(doc);
  const state = { open: [], expanded: 0, refs: references ? new Map() : null };
  const out = renderBlocks(blocks, makeCtx(md, isMap(options) ? options : {}, 0, state, width));
  if (out === '') return '';
  // Each numbered address under the text, in number order: a Markdown definition or a plain note.
  const note = ([url, n]) => (md ? `[${n}]: ${mdUrl(url)}` : `[${n}] ${url}`);
  const defs = state.refs?.size ? `\n\n${[...state.refs].map(note).join('\n')}` : '';
  return `${out}${defs}\n`;
}

export { currentNames } from './current-names.js';
export { FENCE_KEPT_AS_CODE, IMPORT_FELL_BACK, IMPORT_WORK, LINE_NOTICES_CAPPED, LIST_ITEM_SPLIT, MAX_LINE_NOTICES, NESTING_KEPT_AS_TEXT, OLD_NAME_DROPPED, fromMarkdown, readMarkdown } from './from-markdown.js';

/**
 * The document as CommonMark with GFM tables, task lists and strikethrough: readable, one way.
 * With `{ mode: 'round-trip' }`, { markdown, lost }: Markdown that fromMarkdown reads back as the
 * same blocks, for each block import accepts, and the blocks it could not keep that way (round-trip.js).
 * A doc's string title and meta open it as front matter; a value that cannot be written so is in `lost`.
 * With `{ headingOffset: n }` (0 to 5, else a TypeError) each heading is n levels deeper, capped at
 * ######, so the doc nests under a page's own title; round-trip mode refuses an offset.
 * With `{ links: 'reference' }` each link is written [text][n], and `[n]: address` under the text,
 * one number per address; images stay inline; round-trip mode refuses it. Any other value but
 * 'inline' (the default) is a TypeError.
 */
export const toMarkdown = (doc, options) => {
  const offset = headingOffsetOf(options);
  const references = referenceLinksOf(options);
  if (!isMap(options) || options.mode !== 'round-trip') return render(doc, true, options, 0, references);
  // Deeper headings would not read back as the same levels.
  if (offset) throw new TypeError('toMarkdown: round-trip mode cannot take a headingOffset');
  // Round-trip Markdown keeps its own link form.
  if (references) throw new TypeError("toMarkdown: round-trip mode cannot take links: 'reference'");
  // The doc's title and meta open the Markdown as front matter, as import reads them back.
  const front = frontMatterOf(doc);
  const { markdown, lost } = roundTrip(blocksOf(doc), (blocks) => render(blocks, true, options));
  return { markdown: front.text + markdown, lost: [...front.lost, ...lost] };
};

/** The document as readable plain text: no markup, links as "text (url)". With `{ width }`,
 * paragraphs, list items, quotes and callouts wrap at that many terminal cells. With
 * `{ links: 'notes' }` each link is written "text [n]", and "[n] address" under the text, one
 * number per address, as plain-text email does; 'inline' is the default, Markdown's 'reference'
 * is ignored, and any other value is a TypeError. */
export const toPlainText = (doc, options) => render(doc, false, options, widthOf(options), linkNotesOf(options));
