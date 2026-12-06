// SPDX-License-Identifier: Apache-2.0
// render --format pandoc-json: a doc as Pandoc's JSON AST (api 1.23, what pandoc 3 reads with
// pandoc -f json), so Pandoc turns it into Word, LaTeX, EPUB or any of its outputs with no Markdown
// step between. Its row of the render formats (formats.js); this file is the whole of it. Meta title,
// author (a MetaList), date, lang, description and keywords; Header with the heading's anchor as its
// id; Para of Str and Space, with Emph, Strong, Underline, Strikeout, Superscript, Subscript, Code,
// Link, Image and Math; a [n] footnote marker as a Note at the marker; BulletList, OrderedList
// (Decimal, Period) and DefinitionList; BlockQuote; CodeBlock with the language as its class; Table in
// the 1.23 shape; an image with a caption as Figure; a callout as a Div with its tone as a class and a
// title attribute, led by a title Div; HorizontalRule. Any other block keeps its words as Para. The
// tree is built as objects, every piece of doc text through esc, and written by JSON.stringify, so no
// doc text can end a string or open a node. Nothing is run, fetched or read.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutTone, toneLabel } from '../callout-tone.js';
import { anchor } from '../heading-anchors.js';
import { fieldOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

/** Doc text as it goes into the tree: a string, a lone surrogate made a replacement character so the JSON stays well-formed. JSON.stringify escapes the rest. */
const esc = (s) => (typeof ''.toWellFormed === 'function' ? str(s).toWellFormed() : str(s));
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const ATTR = () => ['', [], []];
const node = (t, c) => (c === undefined ? { t } : { t, c });

/** Text as Str and Space nodes, a line break inside it a SoftBreak. */
function words(s) {
  const out = [];
  for (const piece of esc(s).split(/(\s+)/)) {
    if (piece === '') continue;
    out.push(/^\s+$/.test(piece) ? node(piece.includes('\n') ? 'SoftBreak' : 'Space') : node('Str', piece));
  }
  return out;
}
// Spaces at the ends of a run dropped, as pandoc reads a paragraph.
function trimmed(list) {
  let a = 0;
  let b = list.length;
  const blank = (n) => n.t === 'Space' || n.t === 'SoftBreak';
  while (a < b && blank(list[a])) a++;
  while (b > a && blank(list[b - 1])) b--;
  return list.slice(a, b);
}

// The doc's notes, which a [n] after a word marks, and the ones marked: set for one call.
let notes = [];
let used = new Set();
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = [];
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out.push(node('Note', [node('Para', words(notes[n - 1] || '—'))]));
    } else out = out.concat(words(parts[i]));
  }
  return out;
}

/* ── inline ── */

const MARK_OF = { bold: 'Strong', strong: 'Strong', italic: 'Emph', em: 'Emph', var: 'Emph', underline: 'Underline', u: 'Underline', strike: 'Strikeout', s: 'Strikeout', strikethrough: 'Strikeout', sup: 'Superscript', superscript: 'Superscript', sub: 'Subscript', subscript: 'Subscript' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

// A Link around `inlines`; an address safeUrl refuses leaves the words alone.
function link(href, inlines) {
  const url = safeUrl(str(href).trim());
  if (url === null) return inlines;
  return [node('Link', [ATTR(), inlines.length ? inlines : words(url), [esc(url), '']])];
}
const code = (v) => (str(v) === '' ? [] : [node('Code', [ATTR(), esc(v)])]);

function leaf(n, linked) {
  let value = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = isCode ? code(value) : text(value);
  for (const w of new Set(wraps)) out = out.length ? [node(w, out)] : out;
  return url !== undefined ? link(url, out) : out;
}

/** Inline content as Pandoc inlines, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return words(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inline(n, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) {
    const inner = kids();
    return inner.length ? [node(MARK_OF[type], inner)] : [];
  }
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return code(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inline(asList(n.children), depth + 1, true));
    case 'hardBreak': case 'break': return [node('LineBreak')];
    case 'wikilink': return words((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return words(`^${str(n.anchor)}`);
    case 'tag': return words(`#${str(n.name)}`);
    case 'chip': return words([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return words(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : words(objectText(n));
    }
  }
}
const para = (inlines) => {
  const list = trimmed(inlines);
  return list.length ? [node('Para', list)] : [];
};

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
function heading(b, c) {
  const inlines = trimmed(inline(body(b)));
  if (!inlines.length) return [];
  return [node('Header', [rankOf(b), [esc(anchor(c.ids, b.id, inlineText(body(b)))), [], []], inlines])];
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'Strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'Strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const blocks = (list, c) => asList(list).flatMap((k) => block(k, c));

function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return [];
  const inner = { ...c, depth: c.depth + 1 };
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return [node('DefinitionList', items.map((it) => [words(oneLine(inlineText(itemContent(it)))), [blocks(it.children, inner)]]))];
  }
  const out = items.map((it) => {
    const box = b.task === true ? [node('Str', isMap(it) && it.checked === true ? '☒' : '☐'), node('Space')] : [];
    const lead = trimmed(inline(itemContent(it)));
    return [...(lead.length || box.length ? [node('Plain', box.concat(lead))] : []), ...blocks(listChildren(it), inner)];
  });
  if (!ordered) return [node('BulletList', out)];
  const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
  return [node('OrderedList', [[start, node('Decimal'), node('Period')], out])];
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const inner = para(inline(body(b))).concat(cite ? para(words(`— ${oneLine(cite)}`)) : []);
  return inner.length ? [node('BlockQuote', inner)] : [];
}

// A Div with the tone as its class and the title as an attribute, led by a title Div as pandoc 3 writes an alert.
function callout(b, c) {
  const tone = calloutTone(b.tone);
  const title = oneLine(b.title);
  const head = node('Div', [['', ['title'], []], para(words(title || toneLabel(tone)))]);
  const rest = para(inline(body(b))).concat(blocks(isMap(b.slots) ? b.slots.body : [], { ...c, depth: c.depth + 1 }));
  return [node('Div', [['', [tone], title ? [['title', esc(title)]] : []], [head, ...rest]])];
}

function codeBlock(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return [];
  const l = oneLine(lang);
  return [node('CodeBlock', [['', l ? [esc(l)] : [], []], esc(src)])];
}
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? [] : [node('Para', [node('Math', [node(b.display === true ? 'DisplayMath' : 'InlineMath'), esc(tex)])])];
}

// An Image; with a caption, a Figure around it. An address safeImageUrl refuses leaves the words alone.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return para(words([alt, cap].filter(Boolean).join(' ')));
  const img = node('Image', [ATTR(), words(alt || cap), [esc(url), '']]);
  if (!cap) return [node('Para', [img])];
  return [node('Figure', [ATTR(), [null, [node('Plain', words(cap))]], [node('Plain', [img])]])];
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  const inner = isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : [];
  return cap ? [node('Figure', [ATTR(), [null, [node('Plain', words(cap))]], inner])] : inner;
}

// The 1.23 Table: Caption, a ColSpec each, TableHead, one TableBody, an empty TableFoot.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  const cell = (x) => {
    const inlines = trimmed(inline(cellContent(x ?? '')));
    return [ATTR(), node('AlignDefault'), 1, 1, inlines.length ? [node('Plain', inlines)] : []];
  };
  const row = (r) => [ATTR(), Array.from({ length: n }, (_, j) => cell(r[j]))];
  const cap = oneLine(caption);
  return [node('Table', [
    ATTR(),
    [null, cap ? [node('Plain', words(cap))] : []],
    Array.from({ length: n }, () => [node('AlignDefault'), node('ColWidthDefault')]),
    [ATTR(), head.length ? [row(head)] : []],
    [[ATTR(), 0, [], cells.map(row)]],
    [ATTR(), []],
  ])];
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));

// Another block: its plain text as Para, a paragraph each, each equation in it kept as its TeX.
const fallback = (b) => heldText(b, (t) => t, (tex) => tex).split(/\n[ \t]*\n\s*/).flatMap((p) => para(words(p)));

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, heading])),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  equation,
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? [] : fallback(b)),
  divider: () => [node('HorizontalRule')],
};

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return para(words(TOO_DEEP));
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return [];
  }
}

// A meta value as inlines: a string or number, or a list's strings joined.
const metaText = (v) => oneLine(Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const metaInlines = (s) => node('MetaInlines', words(s));
const metaList = (v) => node('MetaList', (Array.isArray(v) ? v : [v]).map(metaText).filter(Boolean).map(metaInlines));

function metaOf(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const out = {};
  const title = isMap(doc) ? oneLine(doc.title) || metaText(meta.title) : '';
  if (title) out.title = metaInlines(title);
  if (metaText(meta.author)) out.author = metaList(meta.author);
  for (const key of ['date', 'lang', 'description']) if (metaText(meta[key])) out[key] = metaInlines(metaText(meta[key]));
  if (metaText(meta.keywords)) out.keywords = metaList(meta.keywords);
  // Pandoc reads meta keys in order; sorted, the output is the same whatever order the doc's meta holds.
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}

/**
 * The document as Pandoc's JSON AST, api 1.23: { "pandoc-api-version", meta, blocks }, as one line of
 * JSON with a newline after it, for pandoc -f json. A [n] marker after a word becomes a Note holding
 * that footnote; a note no marker names is written after the blocks as [n] and its text.
 */
function toPandocJson(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock, ids: new Set() };
    let out = all.flatMap((b) => block(b, c));
    notes.forEach((t, i) => {
      if (!used.has(i + 1)) out = out.concat(para(words(`[${i + 1}] ${t || '—'}`)));
    });
    const ast = { 'pandoc-api-version': [1, 23, 1], meta: Array.isArray(doc) ? {} : metaOf(doc), blocks: out };
    return `${JSON.stringify(ast)}\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is an address pandoc reads; nothing is read here.
    name: 'pandoc-json', writer: '@portable-doc/text toPandocJson', about: "Pandoc's JSON AST (api 1.23), for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output", key: 'pandoc_json', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toPandocJson(doc),
  },
};
