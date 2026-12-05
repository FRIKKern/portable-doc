// SPDX-License-Identifier: Apache-2.0
// toHaddock: a PortableDoc document as Haddock markup, for a Haskell package's Hackage pages. = to
// ====== headings, /emphasis/, __strong__ and @monospace@, <url words> links, "#id" for a link to
// an anchor and #id# before a block with an id, <<src alt>> images, * and (1) lists and [term]:
// definitions nested by indent, > bird-track code (the language dropped), quotes as indented
// paragraphs, a callout's tone label in __strong__, \( \) and \[ \] math, +---+ grid tables and the
// doc's notes as a numbered list at the end; dividers are dropped. Each field is read as the
// plain-text writer reads it. Doc text goes through one escape, a \ before each character Haddock
// reads as markup and before a line opening a block, so { } < > and the rest stay text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, cellWidth, indent, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// A line that would open a heading, a list, a definition or a numbered item: its first character escaped.
const START = /^(?:[-=]|\(\d|\d+\.)/;
/** Text as Haddock shows it as written: a \ before each markup character and before a line opening a block. */
const esc = (s) => str(s).replace(/[\\/'`"@<>#*_[\]|]/g, '\\$&');
const atStart = (l) => l.replace(START, '\\$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph, a blank line dropped; paragraphs of escaped plain text.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s, end = m) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${end}${s.slice(lead + core.length)}`;
}
const strong = (s) => (nonblank(s) ? effect('__', esc(oneLine(str(s)))) : '');
function mono(v) {
  const s = oneLine(str(v));
  return s === '' ? (v === '' ? '' : ' ') : `@${esc(s)}@`;
}
// An anchor's name: the characters a "#id" link and a #id# anchor can hold.
const anchorName = (id) => str(id).replace(/[^\p{L}\p{N}_.:-]/gu, '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s<>\\"]/g, (c) => encodeURIComponent(c));
// <url words> for an address; a section of this doc, its words then "#id"; an address safeUrl refuses, its words.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null) return words;
  if (url.startsWith('#')) {
    const id = anchorName(decodeURIComponent(url.slice(1)));
    return id === '' ? words : join([words.trim(), `"#${id}"`], ' ');
  }
  return words.trim() === '' ? `<${urlEsc(url)}>` : `<${urlEsc(url)} ${oneLine(words)}>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Haddock has emphasis and strong only: underline, strike, sup and sub are written as their words.
const MARK_OF = { bold: '__', strong: '__', italic: '/', em: '/' };

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  // A link's words are plain text: Haddock shows them as written, marks and all.
  if (url !== undefined) return link(url, esc(text));
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(w, out);
  return out;
}

/** Inline content as Haddock, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, d = 0, linked = false) {
  if (d >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, d + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), d + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), esc(inlineText(asList(n.children))));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, d + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const HEADS = { h1: 1, h2: 2, h3: 3 };
function headOf(b) {
  const n = HEADS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(HEADS, b.type));
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'='.repeat(headOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '__' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '__')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// One item a line: * or (n), or [term]: and its definition; a checklist's box ☐ or ☒. An item's
// other blocks, nested lists too, follow it indented four spaces, as Haddock nests them.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  const terms = !ordered && b.task !== true && items.length > 0 && items.every(isTerm);
  const from = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  return items.map((it, i) => {
    if (terms) return `[${oneLine(esc(inlineText(itemContent(it))))}]: ${it.children.map((k) => oneLine(inline(body(k)))).join(' ')}`;
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const line = `${ordered ? `(${from + i})` : '*'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1 })).filter(Boolean);
    return join([line, ...kids.map((s) => indent(s, 4))]);
  }).join(!terms && items.some((it) => listChildren(it).length) ? '\n\n' : '\n');
}

const callout = (b, c) => join([strong(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// The source as > bird-track lines, which Haddock shows as written; the language has no place.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : src.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
}

// \( \) inline and \[ \] displayed; TeX that would end its math early is written as escaped code.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  const [open, close] = b.display === true ? ['\\[', '\\]'] : ['\\(', '\\)'];
  return tex.includes(close) ? mono(tex) : `${open}${tex}${close}`;
}
const inlineMath = (tex) => (tex.includes('\\)') ? mono(tex) : `\\(${tex}\\)`);

// The words as an indented paragraph, the source on a line after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return indent([t, cite && `— ${esc(oneLine(cite))}`].filter(Boolean).join('\n'), 4);
}

// <<src alt>>; with a caption, the caption in emphasis under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`<<${urlEsc(url)}${alt && ` ${esc(alt)}`}>>`, cap && effect('/', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('/', caption)]);
}

// A grid table: +---+ borders, the head row over a +===+ line, each cell padded to its column.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const grid = [head, ...cells].filter((r, i) => i > 0 || r.length).map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))));
  const w = Array.from({ length: n }, (_, j) => Math.max(1, ...grid.map((r) => cellWidth(r[j]))));
  const rule = (ch) => `+${w.map((x) => ch.repeat(x + 2)).join('+')}+`;
  const row = (r) => `|${r.map((s, j) => ` ${s}${' '.repeat(w[j] - cellWidth(s))} `).join('|')}|`;
  return [rule('-'), ...grid.flatMap((r, i) => [row(r), rule(i === 0 && head.length ? '=' : '-')])].join('\n');
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `(${i + 1}) ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes are written at its end; another footnote block's notes are written in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// A block Haddock has no form for: its plain text as paragraphs, each equation in it as \( \).
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([strong(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([strong(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    const out = (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
    // A top-level block with an id gets its #id# anchor before it, a paragraph of its own.
    const id = c.depth === 0 && out !== '' ? anchorName(b.id) : '';
    return id === '' ? out : `#${id}#\n\n${out}`;
  } catch {
    return '';
  }
}

/** Blocks one level below the context's. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/**
 * The document as Haddock markup: the title as a strong lead line (a doc whose first block is a
 * heading saying it has none), then the blocks, then the doc's footnotes as a numbered list.
 */
export function toHaddock(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([named && !said ? strong(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}
