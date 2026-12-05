// SPDX-License-Identifier: Apache-2.0
// toHaddock: a PortableDoc document as Haddock markup, the doc comments Hackage shows for a Haskell
// package. = to ====== headings, /emphasis/, __strong__ and @monospace@, <url words> links and "#id"
// for a section of this doc, <<src alt>> images, * bullets, (1) numbered and [term]: definition lists
// nested by indent, > bird-track code (its language dropped), quotes as indented paragraphs, a
// callout's tone in __strong__ over its text, \( \) and \[ \] math, #id# anchors before a block with
// an id, +---+ grid tables and the doc's notes as a numbered list at the end; dividers are dropped.
// Each field is read as the plain-text writer reads it, as toCreole does, so the word test holds this
// writer to the same words. Doc text goes through one escape, esc: a \ before each character Haddock
// reads as markup, and before what would open a block at a line's start. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// Every character Haddock reads as markup anywhere in a line: \ itself, / emphasis, _ strong,
// @ code, ' ` identifiers, " modules, < > links, # anchors, * and | (bullets, tables), [ ] links.
const MARKUP = /[\\/_@'"`<>#*|[\]]/g;
/** Text as Haddock shows it as written: a \ before each character it would read as markup. */
const esc = (s) => str(s).replace(MARKUP, '\\$&');
// A line that would open a heading, a list or a numbered item: a \ before the mark that opens it
// (after 1 in 1. and 1), so the number still reads as a number). > and * are escaped already.
const atStart = (l) => l.replace(/^(?:[-=(]|(\d+)(?=[.)]))/, (m, n) => (n ? `${n}\\` : `\\${m}`));
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, by = '    ') => s.replace(/^(?=.)/gm, by);
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('__', esc(oneLine(str(s)))) : '');

/* ── inline ── */

// An anchor's name: the id with what would end "#id" or #id# taken out.
const anchorName = (id) => str(id).trim().replace(/[\s"#<>\\]+/g, '-');
const urlEnc = (u) => u.replace(/[\s<>"\\]/g, (c) => encodeURIComponent(c));
// <url words> for an address, words then "#id" for a section of this doc; an address safeUrl
// refuses is its words alone.
function link(href, label) {
  const url = safeUrl(href);
  if (url === null) return label;
  const words = oneLine(label);
  if (url.startsWith('#')) {
    const to = `"#${anchorName(url.slice(1))}"`;
    return to === '"#"' ? label : words === '' ? to : `${words} (${to})`;
  }
  return `<${urlEnc(url)}${words && ` ${words}`}>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '__', em: '/' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em' };
// Haddock has no underline, strike, superscript or subscript: their words are written as they are.
const PLAIN = ['u', 'underline', 'strike', 's', 'strikethrough', 'sup', 'superscript', 'sub', 'subscript'];
// @code@ on one line; Haddock reads markup inside it, so it is escaped too. Spaces only are a space.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return `@${esc(s)}@`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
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
  // A link's words are plain text in Haddock: no @code@ inside < >.
  let out = url !== undefined ? link(url, esc(text)) : code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return out;
}

/** Inline content as Haddock, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  if (PLAIN.includes(type)) return kids();
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), kids(true));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
const heading = (b) => {
  const t = oneLine(inline(body(b))).replace(/^=/, '\\=');
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t}`;
};

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => `[${oneLine(esc(inlineText(itemContent(it))))}]: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`).join('\n');

// * or (n) an item, a checklist's box ☐ or ☒; an item's other blocks, nested lists too, follow it
// after a blank line, four spaces in.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b);
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  let roomy = false;
  const out = items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const line = `${ordered ? `(${start + i})` : '*'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1 })).filter(Boolean);
    if (kids.length) roomy = true;
    return join([line, ...kids.map((k) => indent(k))]);
  });
  return out.join(roomy ? '\n\n' : '\n');
}

// Haddock has no callout: its tone's label (and title) in __strong__, its content, then its body's blocks.
const callout = (b, c) => join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// Bird tracks: each line of the source after "> ", read by Haddock as written.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : src.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
}

// \( \) inline and \[ \] display; TeX holding the closing mark is written as code instead.
const inlineMath = (tex) => (tex.includes('\\)') ? mono(tex) : `\\(${tex}\\)`);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  if (b.display !== true) return inlineMath(tex);
  return tex.includes('\\]') ? code(tex) : `\\[${tex}\\]`;
}

// Haddock has no quote: its words as a paragraph four spaces in, the source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return indent(join([t, cite && `— ${esc(oneLine(cite))}`], '\n'));
}

// <<src alt>>; with a caption, the caption in /emphasis/ under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`<<${urlEnc(url)}${alt && ` ${esc(alt)}`}>>`, cap && effect('/', esc(cap))]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('/', caption)]);
}

// A grid table: +---+ rules, a +===+ rule under the head row, each cell padded to its column.
const width = (s) => [...s].length;
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))));
  const w = Array.from({ length: n }, (_, j) => rows.reduce((m, r) => Math.max(m, width(r[j])), 1));
  const rule = (ch) => `+${w.map((x) => ch.repeat(x + 2)).join('+')}+`;
  const row = (r) => `|${r.map((s, j) => ` ${s}${' '.repeat(w[j] - width(s))} `).join('|')}|`;
  return [rule('-'), ...rows.flatMap((r, i) => [row(r), rule(i === 0 && head.length ? '=' : '-')])].join('\n');
}

// The notes as a numbered list: an empty note keeps its place with a dash.
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `(${i + 1}) ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as \( \).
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
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

// A block with an id gets its #id# anchor on the line before it.
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    const out = (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
    const id = typeof b.id === 'string' ? anchorName(b.id) : '';
    return out !== '' && id !== '' ? `#${id}#\n${out}` : out;
  } catch {
    return '';
  }
}

/** Blocks one level below the context's. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/**
 * The document as Haddock markup: the title as a __strong__ lead line (a doc whose first block is a
 * heading saying it has none), then the blocks, then the doc's footnotes as a numbered list.
 */
export function toHaddock(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}
