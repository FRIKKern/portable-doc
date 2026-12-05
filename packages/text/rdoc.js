// SPDX-License-Identifier: Apache-2.0
// toRdoc: a PortableDoc document as RDoc markup, for a Ruby gem's README.rdoc.
//   = to ======                 headings; the doc's title a = heading unless the first heading says it
//   *b* _i_ +c+ / <b> <em> <tt>  marks: the short form on one plain word, the tags round a run with spaces
//   {words}[address]            links; an image is its address on a line of its own, its alt text under it
//   * item  1. item  [term] text  lists nested by indent, a list of bold terms a labelled list
//   two spaces in               verbatim: code, a displayed equation, a table as plain text's aligned grid
//   >>> then indented lines     quotes;  [<b>Tone — title</b>] then the callout indented;  --- dividers
// Each field is read as the plain-text writer reads it, as toTid does; a block with no form is its plain
// text in paragraphs. Doc text goes through one escape, esc: a backslash before each character RDoc reads
// as markup (\ * + { } [ ] <, and an _ not inside a word) and before an = that opens a line, so no doc
// text becomes a mark, a tag, a link or a heading (a > alone opens nothing). Verbatim is shown as written.
// Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, indent, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { heldText, itemContent, listChildren, tableParts } from './confluence.js';

const word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const escRun = (t) => t.replace(/[\\*+{}[\]<_]/g, (c, i) => (c === '_' && word(t[i - 1]) && word(t[i + 1]) ? c : `\\${c}`)).replace(/(^|\n)([ \t]*)=/g, '$1$2\\=');
// A web address in text stays as written, so RDoc links it; it ends where RDoc's would.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|`\\^]+/g;
/** Text as RDoc shows it as written: the one escape every word of the doc goes through. */
function esc(s) {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (an indented line would be verbatim), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark round written text: *word* on one plain word, <b>a run</b> round anything else.
const FORMS = { strong: ['*', 'b'], em: ['_', 'em'], code: ['+', 'tt'] };
function effect(kind, s) {
  const core = s.trim();
  if (core === '') return s;
  const [ch, tag] = FORMS[kind];
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${/^[A-Za-z0-9]+$/.test(core) ? `${ch}${core}${ch}` : `<${tag}>${core}</${tag}>`}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('strong', esc(oneLine(str(s)))) : '');
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : effect('code', esc(oneLine(str(v)))));

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s[\]{}<>"]/g, (c) => encodeURIComponent(c));
// {words}[address]: a web address as is, a relative one as link:; a #section of this doc or a refused address is its words.
function link(href, label) {
  const words = esc(oneLine(str(label)));
  const url = safeUrl(str(href).trim());
  if (url === null || url.startsWith('#')) return words;
  const to = `${/^[a-z][a-z0-9+.-]*:/i.test(url) ? '' : 'link:'}${urlEsc(url)}`;
  return `{${words || esc(url)}}[${to}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// RDoc has no strike, underline, superscript or subscript: those keep their words alone.
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em' };
const PLAIN = new Set(['underline', 'strike', 's', 'strikethrough', 'sup', 'superscript', 'sub', 'subscript']);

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
  for (const w of wraps) out = effect(w, out);
  return out;
}

/** Inline content as RDoc, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARK_OF[type], kids());
  if (PLAIN.has(type)) return kids();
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
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
const headingLine = (words, level) => (words === '' ? '' : `${'='.repeat(level)} ${words}`);

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// [term] its first paragraph, each other paragraph under it, indented.
const definitions = (b) =>
  asList(b.items).map((it) => {
    const [first = '', ...rest] = asList(it.children).map((k) => para(inline(body(k))));
    return join([`[${esc(oneLine(inlineText(itemContent(it))))}] ${first}`.trimEnd(), ...rest.map((p) => indent(p, 2))]);
  }).join('\n');

// * or 1. an item; a nested list and an item's other blocks under it at its words' column; a checklist's box ☐ or ☒.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b);
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  return items.map((it, k) => {
    const mark = ordered ? `${start + k}. ` : '* ';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let out = `${mark}${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const s = block(k, c);
      if (s !== '') out += `${LIST_TYPES.includes(k.type) ? '\n' : '\n\n'}${indent(s, mark.length)}`;
    }
    return out;
  }).join('\n');
}

// [<b>Tone — title</b>] then the content and the body, indented under it: a labelled list item.
function callout(b, c) {
  const inner = join([para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return join([`[${bold(calloutLabel(b))}]`, indent(inner, 2)], '\n');
}

// Verbatim: each line two spaces in, as written.
function code(source) {
  const src = str(source).replace(/^\n+/, '').trimEnd();
  return src.trim() === '' ? '' : indent(src, 2);
}

const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// >>> then the words, and the source after a dash, indented: RDoc's block quote.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n');
  return t === '' ? '' : `>>>\n${indent(t, 2)}`;
}

const caption = (s) => (nonblank(s) ? effect('em', esc(oneLine(str(s)))) : '');
// The address on its own line, which RDoc shows as the image; the alt text and caption under it.
function image(b, cap = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  return join([url === null ? '' : urlEsc(url), lines(esc(oneLine(str(b.alt)))), caption(cap)]);
}

// A table as plain text's aligned grid, verbatim, each equation in it as its TeX; merged cells as plain text writes them.
const table = (b) => heldText(b, code, (tex) => tex);

function figure(b, c) {
  const k = b.child;
  if (isMap(k) && k.type === 'image') return image(k, b.caption);
  return join([isMap(k) ? blocks([k], c) : '', caption(b.caption)]);
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in <tt>.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading: (b) => headingLine(oneLine(inline(body(b))), levelOf(b)),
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
  table: (b) => (tableParts(b)?.n === 0 ? '' : table(b)),
  footnote,
  divider: () => '---',
};
HANDLERS.h1 = HANDLERS.heading;
HANDLERS.h2 = HANDLERS.heading;
HANDLERS.h3 = HANDLERS.heading;

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, { ...c, depth: c.depth + 1 }).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, c)));

/**
 * The document as RDoc: the title as a = heading (unless the first block is a heading saying it), then
 * the blocks, and the doc's footnotes as a numbered list where its footnote block stands.
 */
export function toRdoc(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = all.map((b) => (b === notesBlock ? noteList(notesOf(b)) : block(b, c)));
  const written = join([named && !said ? headingLine(esc(named), 1) : '', ...out]);
  return written === '' ? '' : `${written}\n`;
}
