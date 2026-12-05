// SPDX-License-Identifier: Apache-2.0
// toTexinfo: a PortableDoc document as a Texinfo manual, the source GNU manuals build to Info, HTML and
// PDF from. A \input texinfo header with @setfilename from the doc's slug and @settitle from its title,
// a @titlepage and the Top node; then each top-level heading a @node with @chapter, @section,
// @subsection or @subsubsection by its depth in the outline (deeper ones, and headings inside another
// block, an unnumbered @subsubheading), each node with children closing on an @menu of them; @emph,
// @strong, @code, @sup, @sub and @var marks, @uref links, @image, @itemize and @enumerate lists,
// @table @asis for bold terms, @multitable with @headitem, @example for code, @quotation for quotes and
// callouts (the tone's label as its type), @footnote at a note's first marker and @sp 1 for a divider.
// Each field is read as the plain-text writer reads it, as toTid does. Doc text goes through one escape,
// esc: @ { } become @@ @{ @}, so nothing in it is a command; < > and the rest are text already.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { slug } from './heading-anchors.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/** Text as Texinfo shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(/[@{}]/g, '@$&');
// An argument of a command that takes several, where a comma would end it.
const arg = (s) => esc(s).replace(/,/g, '@comma{}');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line trimmed, a blank one dropped, @* breaking them.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('@*\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function wrap(cmd, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}@${cmd}{${core}}${s.slice(lead + core.length)}`;
}

// The doc's notes, those a marker placed, and whether a marker may place one here: set for one call.
let notes = [];
let used = new Set();
let notesHere = true;
/** Words with the first [n] after a word that names one of the doc's notes written as that @footnote. */
function words(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notesHere && notes[n - 1] && !used.has(n) && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out += `@footnote{${esc(notes[n - 1])}}`;
    } else out += esc(parts[i]);
  }
  return out;
}

/* ── inline ── */

// @uref{address, words}; a section of this doc or a refused address is its words.
function link(href, label) {
  const url = safeUrl(href);
  const w = oneLine(label);
  if (url === null || url.startsWith('#')) return esc(w);
  return w === '' || w === url ? `@uref{${arg(url)}}` : `@uref{${arg(url)}, ${arg(w)}}`;
}
const mono = (v) => (oneLine(v) === '' ? (str(v) === '' ? '' : ' ') : `@code{${esc(oneLine(v))}}`);

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Each mark's command; underline and strike have none, so their words stay plain.
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'emph', em: 'emph', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub', underline: '', u: '', strike: '', s: '', strikethrough: '' };

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  let named = false;
  let url;
  const wraps = [];
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) { if (MARK_OF[name]) wraps.push(MARK_OF[name]); }
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') [text, named] = [markAttr(m, 'fallback'), true];
  }
  let out = url !== undefined ? link(url, text) : code ? mono(text) : named ? wrap('var', esc(text)) : words(text);
  for (const w of wraps) out = wrap(w, out);
  return out;
}

/** Inline content as Texinfo, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return MARK_OF[type] ? wrap(MARK_OF[type], kids()) : kids();
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return typeof n.resolved === 'string' && n.resolved !== '' ? esc(n.resolved) : wrap('var', esc(str(n.fallback)));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── the outline: a node for each top-level heading ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const SECTIONS = ['chapter', 'section', 'subsection', 'subsubsection'];

/** Each top-level heading's node { name, depth, parent, kids }, under a Top node; a name has no , : . ( ) or @ { } and is used once. */
function outline(all) {
  const top = { name: 'Top', kids: [] };
  const nodes = new Map();
  const seen = new Set(['top']);
  const stack = [];
  for (const b of all) {
    if (!isHeading(b)) continue;
    const said = oneLine(inlineText(body(b)));
    if (said === '') continue;
    const level = levelOf(b);
    while (stack.length && stack.at(-1).level >= level) stack.pop();
    if (stack.length >= SECTIONS.length) continue;
    const base = oneLine(said.replace(/[,:.()@{}\p{Cc}]/gu, ' ')) || 'Section';
    let name = base;
    for (let i = 2; seen.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    seen.add(name.toLowerCase());
    const parent = stack.at(-1)?.node ?? top;
    const node = { name, depth: stack.length, parent, kids: [] };
    parent.kids.push(node);
    stack.push({ level, node });
    nodes.set(b, node);
  }
  return nodes;
}
const menu = (node) => `@menu\n${node.kids.map((k) => `* ${k.name}::`).join('\n')}\n@end menu`;

/* ── blocks ── */

// A node's heading, its parent's menu before it when it is the first child; another an unnumbered heading.
function heading(b, c) {
  notesHere = false;
  let t;
  try {
    t = oneLine(inline(body(b)));
  } finally {
    notesHere = true;
  }
  if (t === '') return '';
  const node = c.nodes.get(b);
  if (!node) return `@${['heading', 'subheading'][levelOf(b) - 1] ?? 'subsubheading'} ${t}`;
  const first = node.parent.kids[0] === node && (node.parent.parent || !c.bare);
  return join([first ? menu(node.parent) : '', `@node ${node.name}\n@${SECTIONS[node.depth]} ${t}`]);
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, c) => `@table @asis\n${asList(b.items).map((it) => `@item ${oneLine(esc(inlineText(itemContent(it))))}\n${blocks(it.children, c)}`).join('\n\n')}\n@end table`;

function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) return definitions(b, c);
  const start = Number.isSafeInteger(b.start) && b.start > 1 ? ` ${b.start}` : '';
  const out = items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const kids = listChildren(it).map((k) => [k, block(k, { ...c, depth: c.depth + 1 })]).filter(([, s]) => s !== '');
    return [`@item ${box}${para(inline(itemContent(it)))}`.trimEnd(), ...kids.map(([k, s]) => (LIST_TYPES.includes(k.type) ? s : `\n${s}`))].join('\n');
  });
  return ordered ? `@enumerate${start}\n${out.join('\n')}\n@end enumerate` : `@itemize @bullet\n${out.join('\n')}\n@end itemize`;
}

// The source as written in @example, its language a comment line first.
function code(source, lang = '') {
  const src = str(source).replace(/^\n+|\n+$/g, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return `@example\n${/^[\w+#.-]{1,40}$/.test(l) ? `@c ${l}\n` : ''}${esc(src)}\n@end example`;
}
// Texinfo math is TeX that takes no @ { } as written: a displayed equation is its TeX as code, an inline one @code.
const equation = (b) => (str(b.tex).trim() === '' ? '' : b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex)));

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return `@quotation\n${join([t, cite && `@author ${esc(oneLine(cite))}`], '\n')}\n@end quotation`;
}
const callout = (b, c) => join([`@quotation ${esc(calloutLabel(b))}`, join([para(inline(body(b))), blocks(isMap(b.slots) ? b.slots.body : [], c)]), '@end quotation'], '\n');

// A caption puts its block in a @float with a @caption.
const float = (kind, inner, caption) => (inner === '' || nonblank(caption) === '' ? inner : `@float ${kind}\n${inner}\n@caption{${esc(oneLine(caption))}}\n@end float`);
// @image{name,,,alt,.ext}: the address with its extension apart. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  if (url === null) return lines(esc([alt, oneLine(caption)].filter(Boolean).join('\n\n')));
  const [, name, ext = ''] = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/.exec(url);
  return float('Figure', `@image{${arg(name)},,,${arg(alt)},${arg(ext)}}`, caption);
}

const cell = (x) => oneLine(inline(cellContent(x)));
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0 || (!head.length && !cells.length)) return '';
  const row = (r, item) => `@${item} ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' @tab ')}`.trimEnd();
  const fractions = Array.from({ length: n }, () => (1 / n).toFixed(2)).join(' ');
  return float('Table', [`@multitable @columnfractions ${fractions}`, ...(head.length ? [row(head, 'headitem')] : []), ...cells.map((r) => row(r, 'item')), '@end multitable'].join('\n'), caption);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table') return table(b.child, c, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', nonblank(b.caption) && `@emph{${esc(oneLine(b.caption))}}`]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// Notes no marker placed, each [n] and its words, where their footnote block stands.
const noteParas = (list, placed) => join(list.map((t, i) => (t === '' || placed(i + 1) ? '' : `[${i + 1}] ${esc(t)}`)));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteParas(notesOf(b), () => false));
const bold = (s) => (nonblank(s) ? `@strong{${esc(oneLine(s))}}` : '');

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in @code.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), (tex) => `@code{${esc(tex)}}`);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: quote,
  quote,
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(fieldOf(b, 'children'), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(fieldOf(b, 'blocks'), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(t.blocks, c)]))),
  image: (b) => image(b),
  figure,
  table: (b, c) => table(b, c),
  footnote,
  divider: () => '@sp 1',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/* ── the manual ── */

function header(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const title = esc(oneLine(doc.title)) || 'Untitled';
  const authors = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => esc(oneLine(typeof a === 'string' ? a : ''))).filter(Boolean);
  const file = slug(nonblank(meta.slug) || oneLine(doc.title)) || 'manual';
  return [
    '\\input texinfo',
    `@setfilename ${file}.info`,
    '@documentencoding UTF-8',
    `@settitle ${title}`,
    '',
    '@titlepage',
    `@title ${title}`,
    ...authors.map((a) => `@author ${a}`),
    '@end titlepage',
    '',
    '@node Top',
    `@top ${title}`,
  ].join('\n');
}

/**
 * The document as a Texinfo manual: the header, title page and Top node, then the blocks, each
 * top-level heading a node in the outline, and @bye. Each [n] after a word that names one of the
 * doc's notes is that note's @footnote, at its first marker; a note no marker places stays where the
 * footnote block stands. `body: true` writes the blocks alone, with no header, Top node or @bye.
 */
export function toTexinfo(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  notesHere = true;
  try {
    const c = { depth: 0, notesBlock, nodes: outline(all), bare };
    const out = all.map((b) => block(b, c));
    const at = all.indexOf(notesBlock);
    if (at >= 0) out[at] = noteParas(notes, (n) => used.has(n));
    const text = join(out);
    if (bare) return text === '' ? '' : `${text}\n`;
    return `${join([header(Array.isArray(doc) || !isMap(doc) ? {} : doc), text])}\n\n@bye\n`;
  } finally {
    notes = [];
    used = new Set();
    notesHere = true;
  }
}
