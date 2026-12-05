// SPDX-License-Identifier: Apache-2.0
// toMuse: a PortableDoc document as Emacs Muse text, the markup Amusewiki publishes books and libraries
// from. #title, #author, #date and #lang directives from the doc, a blank line, then the body: * to *****
// headings; *emphasis*, **strong**, _underline_, =code= and <del> <sup> <sub>; [[url][words]] links and
// [[src][alt]] images; - and 1. lists nested by indent, term :: definition lists; || head and | body table
// rows; <src lang="x"> code, or <example> with no language; <quote> quotes and callouts, the callout's
// label in **bold** first; ---- dividers and the notes as [1] lines at the end. Each field is read as the
// plain-text writer reads it, as toTid does. Doc text goes through one escape, esc: each run of characters
// Muse reads as markup sits in <verbatim>, which holds no letter, so no run can hold a </verbatim>. A
// typed note marker [1] stays, so it links its note. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// A note marker inside a line (kept), else a run of markup characters, a :: (a definition), a ; that
// opens a line (a comment) or a line of four dashes (a divider).
const MARKUP = /(?<=.)(\[\d{1,4}\])(?![[\]])|[*_=[\]<>#~|]+|:{2,}|(?<=^[ \t]*);|(?<=^[ \t]*)-{4,}/gm;
/** Text as Muse shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(MARKUP, (m, note) => (note ? m : `<verbatim>${m}</verbatim>`));
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A paragraph: no line opens with a space (that would make a quote or a list item), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('<br>\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(s))) : '');

/* ── inline ── */

// =code= when it holds no = and has no space at either end, else <code>; code holding </code> is escaped text.
function mono(v) {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  if (/^[^=\s](?:[^=]*[^=\s])?$/.test(s)) return `=${s}=`;
  return s.includes('</code>') ? esc(s) : `<code>${s}</code>`;
}

const address = (u) => u.replace(/[\s[\]<>"]/g, (ch) => encodeURIComponent(ch));
// Brackets in a link's words would end it: they are written as parentheses.
const linkWords = (s) => esc(oneLine(s).replace(/\[/g, '(').replace(/\]/g, ')'));
// [[address][words]]; a section of this doc (no anchor is written) or a refused address is its words.
function link(href, label) {
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return esc(oneLine(label));
  const words = oneLine(label);
  return words === '' || words === url ? `[[${address(url)}]]` : `[[${address(url)}][${linkWords(words)}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**'], em: ['*'], u: ['_'], s: ['<del>', '</del>'], sup: ['<sup>', '</sup>'], sub: ['<sub>', '</sub>'] };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const mark = (name, s) => effect(MARKS[name][0], s, MARKS[name][1]);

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
  let out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  for (const w of new Set(wraps)) out = mark(w, out);
  return out;
}

/** Inline content as Muse, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return mark(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function heading(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'*'.repeat(Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 5) : 2)} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => ` ${oneLine(esc(inlineText(itemContent(it))))} :: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:\*+ |<(?:src|example|quote)|----)/;
// One line an item, indented one space past its parent's words: - or 1.; a checklist's box ☐ or ☒. An
// item's other blocks continue its line after a <br> when they are one line, else follow the list.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.indent === '' && items.every(isTerm)) return definitions(b);
  const out = [];
  items.forEach((it, i) => {
    const marker = ordered ? `${i + 1}.` : '-';
    const indent = `${c.indent} `;
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${indent}${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = nested ? list(k, { ...c, depth: c.depth + 1, indent: `${indent}${' '.repeat(marker.length)}` }, k.ordered === true || /^(ordered-list|numbered_list)$/.test(k.type)) : block(k, { ...c, depth: c.depth + 1 });
      if (s === '') continue;
      if (nested) {
        out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` <br> ${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    out.push(line);
  });
  return out.filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').trimEnd();
}

const quoteOf = (inner) => (inner === '' ? '' : `<quote>\n${inner}\n</quote>`);
// <quote> the words, the source after them.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return quoteOf(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']));
}
// A <quote> with the tone's label (and title) in bold first, the content, then the body.
const callout = (b, c) => quoteOf(join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]));

// <src lang="x"> with a language, else <example>; the source as written, which Muse reads no markup in.
// Source holding its own closing tag is written as escaped paragraphs.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  if (/^[\w+#.-]{1,40}$/.test(l) && !src.includes('</src>')) return `<src lang="${l}">\n${src}\n</src>`;
  return src.includes('</example>') ? lines(esc(src)) : `<example>\n${src}\n</example>`;
}
const equation = (b) => (str(b.tex).trim() === '' ? '' : b.display === true ? code(str(b.tex).trim()) : mono(b.tex));

// [[src][alt]]; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = esc(oneLine(str(caption)));
  if (url === null) return lines(esc([alt, oneLine(str(caption))].filter(Boolean).join('\n\n')));
  return join([alt ? `[[${address(url)}][${linkWords(alt)}]]` : `[[${address(url)}]]`, cap && effect('*', cap)]);
}

// |+ caption +|, a head row with || between cells, body rows with |; an empty cell is ~~, a space.
const cell = (x) => oneLine(inline(cellContent(x))) || '~~';
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, sep) => Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(sep);
  const cap = esc(oneLine(caption));
  return [...(cap ? [`|+ ${cap} +|`] : []), ...(head.length ? [row(head, ' || ')] : []), ...cells.map((r) => row(r, ' | '))].join('\n');
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('*', caption)]);
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `[${i + 1}] ${t ? esc(t) : '—'}`).join('\n\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in =code=.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // Leading spaces kept: a list item's line opens with one.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+/, '').trimEnd();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

/* ── directives ── */

const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
function directives(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const authors = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => oneLine(nonblank(isMap(a) ? a.name : a))).filter(Boolean);
  const lang = oneLine(nonblank(meta.lang));
  const fields = [['title', oneLine(nonblank(doc.title))], ['author', authors.join(', ')], ['date', oneLine(nonblank(meta.date))], ['lang', LANG.test(lang) ? lang : '']];
  return fields.filter(([, v]) => v !== '').map(([k, v]) => `#${k} ${k === 'lang' ? v : esc(v)}\n`).join('');
}

/**
 * The document as Muse: the directives and a blank line, then the blocks and the doc's footnotes as
 * [n] lines at the end. `body: true` leaves the directives out: the text alone, for a writer that
 * reads only the doc's words.
 */
export function toMuse(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, indent: '', notesBlock };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  const text = out === '' ? '' : `${out}\n`;
  const head = bare || !isMap(doc) ? '' : directives(doc);
  return head === '' ? text : `${head}\n${text}`;
}
