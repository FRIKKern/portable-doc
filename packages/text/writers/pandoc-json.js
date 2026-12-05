// SPDX-License-Identifier: Apache-2.0
// toPandocJson: a PortableDoc document as Pandoc's JSON AST (api 1.23), what `pandoc -f json` reads, so
// a doc reaches Word, LaTeX, EPUB or any Pandoc output with no Markdown detour. The meta's title, author,
// date, description, keywords and lang; headings as Header with their anchor as id; marks, links,
// images, Code and Math inline; a footnote marker [n] as a Note in its place; bullet, ordered and
// definition lists; BlockQuote; CodeBlock with the language as its class; a table in the 1.23 shape; a
// captioned image as a Figure; a callout as a Div of its tone with a title attribute; a divider a
// HorizontalRule. Any other block keeps its words as paragraphs. The tree is built as objects and
// written by JSON.stringify, so no doc text can leave its string; each piece goes through esc. No
// program is run and nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { numberText } from '../number-text.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A lone surrogate, which no UTF-8 file can hold: JSON.stringify would write it as a \udXXX escape.
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
/** Doc text as a JSON string holds it: the one escape every piece of doc text goes through; JSON.stringify then escapes " \ and control characters. */
const esc = (s) => str(s).replace(LONE, '\ufffd');
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const node = (t, c) => (c === undefined ? { t } : { t, c });
const attr = (id = '', classes = [], kv = []) => [id, classes, kv];
const isGap = (n) => n.t === 'Space' || n.t === 'SoftBreak';

const tokens = (s) => s.split(/([ \t\r\n]+)/).filter((p) => p !== '').map((p) => (/^[ \t\r\n]+$/.test(p) ? node(p.includes('\n') ? 'SoftBreak' : 'Space') : node('Str', p)));
// The too-deep notice as one Str, so it reads whole.
const tooDeep = () => [node('Str', TOO_DEEP)];
/** Text as inlines: each word a Str, a run of spaces a Space, one holding a line end a SoftBreak; the too-deep notice whole. */
const words = (s) => esc(s).split(TOO_DEEP).flatMap((part, i) => (i ? [...tooDeep(), ...tokens(part)] : tokens(part)));
const trim = (inl) => {
  let [a, b] = [0, inl.length];
  while (a < b && isGap(inl[a])) a++;
  while (b > a && isGap(inl[b - 1])) b--;
  return inl.slice(a, b);
};
const para = (inl, t = 'Para') => (trim(inl).length ? [node(t, trim(inl))] : []);
const plain = (inl) => para(inl, 'Plain');
const strong = (s) => para(wrap('Strong', words(oneLine(str(s)))));
const lines = (s) => s.split(/\n[ \t]*\n\s*/).flatMap((p) => para(words(p)));

/* ── inline ── */

const MARKS = { bold: 'Strong', strong: 'Strong', italic: 'Emph', em: 'Emph', underline: 'Underline', strike: 'Strikeout', s: 'Strikeout', strikethrough: 'Strikeout', sup: 'Superscript', superscript: 'Superscript', sub: 'Subscript', subscript: 'Subscript' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wrap = (t, inl) => (inl.some((n) => !isGap(n)) ? [node(t, inl)] : inl);
const code = (s) => node('Code', [attr(), esc(s)]);

// A link to a section of this doc is #its anchor; any other safe address as it is.
function link(url, label, c) {
  if (url === null) return label;
  const id = url.startsWith('#') ? url.slice(1) : '';
  const target = c.ids.has(id) ? `#${c.ids.get(id)}` : url;
  return [node('Link', [attr(), label.length ? label : words(url), [esc(target), '']])];
}

// Prose: a footnote marker [n] the doc's notes hold is a Note of note n at its first marker; a later one stays [n].
const prose = (t, c) =>
  t.split(/(\[\d+\])/).flatMap((part, i) => {
    const n = i % 2 ? Number(part.slice(1, -1)) : 0;
    if (!(n >= 1 && c.notes[n - 1]) || c.placed.has(n)) return words(part);
    c.placed.add(n);
    return [node('Note', para(words(c.notes[n - 1])))];
  });

function leaf(n, c, linked) {
  let text = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARKS, name)) wraps.push(MARKS[name]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = isCode ? (text === '' ? [] : [code(text)]) : prose(text, c);
  for (const w of wraps) out = wrap(w, out);
  return url === undefined ? out : link(url, out, c);
}

/** Inline content as Pandoc inlines, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return tooDeep();
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inline(n, c, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARKS, type)) return wrap(MARKS[type], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return codeValue(n) === '' ? [] : [code(codeValue(n))];
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true), c);
    case 'wikilink': return words((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return words(`^${str(n.anchor)}`);
    case 'tag': return words(`#${str(n.name)}`);
    case 'chip': return words([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return words(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : words(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { heading: undefined, h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
function heading(b, c) {
  const inl = trim(inline(body(b), c).map((n) => (n.t === 'SoftBreak' ? node('Space') : n)));
  return inl.length ? [node('Header', [levelOf(b), attr(c.headingId.get(b) ?? ''), inl])] : [];
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARKS[str(n.type)] === 'Strong' || (n.type === 'text' && asList(n.marks).some((m) => MARKS[markName(m)] === 'Strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// BulletList or OrderedList (start, Decimal, Period); a checklist's items open with \u2610 or \u2612, as Pandoc reads
// [ ] and [x]; a list of bold terms a DefinitionList.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return [];
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return [node('DefinitionList', items.map((it) => [words(oneLine(inlineText(itemContent(it)))), [blocks(it.children, c)]]))];
  }
  const box = (item) => (b.task === true ? [node('Str', isMap(item) && item.checked === true ? '\u2612' : '\u2610'), node('Space')] : []);
  const out = items.map((item) => [...plain([...box(item), ...inline(itemContent(item), c)]), ...blocks(listChildren(item), c)]);
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return [ordered ? node('OrderedList', [[start, node('Decimal'), node('Period')], out]) : node('BulletList', out)];
}

function callout(b, c) {
  const title = esc(oneLine(nonblank(b.title)));
  const inner = [...para(inline(body(b), c)), ...blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)];
  return [node('Div', [attr('', [calloutTone(b.tone)], title ? [['title', title]] : []), inner])];
}

function steps(b, c) {
  const stepBlocks = (s) => asList(itemOf(s, 'steps.steps[]', 'blocks'));
  const kept = asList(b.steps).filter(isMap).filter((s) => str(s.title) !== '' || stepBlocks(s).length);
  return kept.length ? [node('OrderedList', [[1, node('Decimal'), node('Period')], kept.map((s) => [...strong(s.title), ...blocks(stepBlocks(s), c)])])] : [];
}

function codeBlock(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return [];
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return [node('CodeBlock', [attr('', l ? [l] : []), esc(src)])];
}

const math = (tex, display = false) => node('Math', [node(display ? 'DisplayMath' : 'InlineMath'), esc(tex)]);
const equation = (b) => (str(b.tex).trim() === '' ? [] : [node('Para', [math(str(b.tex).trim(), b.display === true)])]);

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const inner = [...para(inline(body(b), c)), ...(cite ? para([node('Str', '—'), node('Space'), ...words(oneLine(cite))]) : [])];
  return inner.length ? [node('BlockQuote', inner)] : [];
}

// An Image, with its size in pixels; captioned, a Figure. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines([alt, cap].filter(Boolean).join('\n\n'));
  const size = ['width', 'height'].filter((k) => /^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0).map((k) => [k, `${str(b[k]).trim()}px`]);
  const img = node('Image', [attr('', [], size), words(alt), [esc(url), '']]);
  return cap ? [node('Figure', [attr(), [null, plain(words(cap))], [node('Plain', [img])]])] : [node('Para', [img])];
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, c, str(b.caption));
  return [...(isMap(b.child) ? blocks([b.child], c) : []), ...para([node('Emph', words(oneLine(str(b.caption))))].filter((n) => n.c.length))];
}

// Pandoc 1.23's Table: attr, caption, a ColSpec a column, the head, one body, an empty foot.
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  const cell = (x) => [attr(), node('AlignDefault'), 1, 1, plain(inline(cellContent(x ?? ''), c).map((k) => (k.t === 'SoftBreak' ? node('Space') : k)))];
  const row = (r) => [attr(), Array.from({ length: n }, (_, j) => cell(r[j]))];
  const cap = oneLine(caption);
  const specs = Array.from({ length: n }, () => [node('AlignDefault'), node('ColWidthDefault')]);
  return [node('Table', [attr(), [null, cap ? plain(words(cap)) : []], specs, [attr(), head.length ? [row(head)] : []], [[attr(), 0, [], cells.map(row)]], [attr(), []]])];
}

// A note no marker placed, and another footnote block's notes, are written in place as [n] and their words.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return own.flatMap((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? [] : para([node('Str', `[${numberText(i + 1)}]`), node('Space'), ...words(t)])));
}

// Another block: its plain text as paragraphs, each equation in it an InlineMath of its TeX.
function fallback(b) {
  const tex = [];
  const text = heldText(b, (t) => t.replace(/\ue000/g, '\ufffd'), (m) => (tex.push(m), '\ue000'));
  let k = 0;
  return text.split(/\n[ \t]*\n\s*/).flatMap((p) => para(p.split('\ue000').flatMap((part, i) => (i ? [math(tex[k++]), ...words(part)] : words(part)))));
}

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  steps,
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => asList(b.tabs).filter(isMap).flatMap((t) => [...strong(t.label), ...codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language)]),
  diff: (b) => [...lines([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')), ...codeBlock(str(b.diff), 'diff')],
  terminal: (b, c) => [...strong(b.title), ...blocks(asList(fieldOf(b, 'children')), c), ...lines(str(b.footer))],
  equation,
  // Tabs and an expandable have no Pandoc form: each label or the summary in bold over its blocks.
  tabs: (b, c) => asList(b.tabs).filter(isMap).flatMap((t) => [...strong(t.label), ...blocks(asList(t.blocks), c)]),
  expandable: (b, c) => [...strong(b.summary), ...blocks(asList(fieldOf(b, 'blocks')), c)],
  image: (b) => image(b),
  figure,
  table: (b, c) => table(b, c),
  footnote,
  divider: () => [node('HorizontalRule')],
};

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return [node('Para', tooDeep())];
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return [];
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => asList(list).flatMap((b) => block(b, { ...c, depth: c.depth + 1 }));

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/** The meta, its keys in the order Pandoc writes them: author, date, description, keywords, lang, title. */
function metaOf(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const inl = (v) => node('MetaInlines', words(v));
  const one = (v) => oneLine(nonblank(isMap(v) ? v.name : v));
  const authors = (Array.isArray(meta.author) ? meta.author : [meta.author]).map(one).filter(Boolean);
  const keywords = asList(meta.keywords ?? meta.tags).map(one).filter(Boolean);
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? meta.lang.trim() : '';
  const out = {};
  if (authors.length) out.author = node('MetaList', authors.map(inl));
  for (const k of ['date', 'description']) if (one(meta[k])) out[k] = inl(one(meta[k]));
  if (keywords.length) out.keywords = node('MetaList', keywords.map(inl));
  if (lang) out.lang = inl(lang);
  const title = isMap(doc) ? one(doc.title) : '';
  if (title) out.title = inl(title);
  return out;
}

const isHeading = (b) => isMap(b) && Object.hasOwn(LEVELS, str(b.type));

/**
 * The document as Pandoc's JSON AST, api 1.23, one line of JSON. `body: true` writes only the heading ids
 * a doc gives, no slug ids: an id made of a heading's words is its words again, for a writer that reads only the doc's words.
 */
export function toPandocJson(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  // Each top-level heading's anchor as the HTML renderer gives it (its id, else a slug of its words,
  // else section; -2, -3 once taken), each base's next suffix kept so a thousand alike take no square.
  const ids = new Map();
  const headingId = new Map();
  const next = new Map();
  for (const b of all) {
    if (!isHeading(b)) continue;
    const base = (typeof b.id === 'string' ? b.id.trim() : '') || slug(inlineText(body(b))) || 'section';
    let a = base;
    for (let n = next.get(base) ?? 2; ids.has(a); n++) {
      a = `${base}-${numberText(n)}`;
      next.set(base, n + 1);
    }
    ids.set(a, esc(a));
    if (!bare || (typeof b.id === 'string' && b.id.trim())) headingId.set(b, esc(a));
  }
  const c = { depth: 0, notes, notesBlock, placed: new Set(), ids, headingId };
  const out = all.flatMap((b) => block(b, c));
  return `${JSON.stringify({ 'pandoc-api-version': [1, 23, 1], meta: metaOf(doc), blocks: out })}\n`;
}

export const writer = {
  order: 231,
  format: {
    // Not a playground tab yet, and not in MCP until its README lists it. Nothing is fetched or run.
    name: 'pandoc-json', writer: '@portable-doc/text toPandocJson', about: "Pandoc's JSON AST, for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output", key: 'pandoc_json', ending: 'json', mcp: false, options: [], flags: [],
    write: (doc) => toPandocJson(doc),
  },
  registry: [
    // Pandoc JSON, read raw by the keep tests: the blocks with no slug ids, as TEI's row writes them.
    { order: 211, name: 'Pandoc JSON', package: '@portable-doc/text', export: 'toPandocJson', writes: 'pandoc-json', write: (blocks) => ({ output: toPandocJson(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Pandoc JSON reader yet, it is unread and packages/text/pandoc-json-writer.test.mjs pins the form.
const PINNED = (what) => `no Pandoc JSON reader here yet: packages/text/pandoc-json-writer.test.mjs pins its ${what}`;
const UNPINNED = (what) => `no Pandoc JSON reader here yet for its ${what}`;

// What each writers-keep test reads of this file's registry writer, by test: the losses it declares
// (unread, excused, ...) and how the format shows what a test checks. A test-side declaration, kept
// out of the runtime: render and the playground read only `writer`.
export const keeps = {
  'Pandoc JSON': {
    anchors: { noAnchors: "no Pandoc JSON reader here yet for a Header's id; packages/text/pandoc-json-writer.test.mjs pins a heading's id and a #link to it" },
    'block-ids': { noAnchors: 'Pandoc JSON writes an id on a top-level heading only; any other block with an id gets no anchor' },
    callouts: { unread: PINNED('callouts (a Div with the tone as its class and a title attribute)') },
    code: { unread: PINNED('code (a CodeBlock with the language as its class)') },
    'code-tabs': { unread: UNPINNED('code tabs (each its label in bold over a CodeBlock)') },
    diagrams: { unread: UNPINNED('diagrams, written as their plain text in paragraphs') },
    embeds: { unread: UNPINNED('embeds, written as their plain text in paragraphs') },
    equations: { unread: PINNED('math (Math, DisplayMath for a displayed one)') },
    escape: { unread: PINNED('escapes (JSON strings, so { } < > " and \\ in doc text stay text)') },
    expandables: { unread: UNPINNED('expandables: Pandoc has no folded block, so the summary is a bold paragraph over its blocks') },
    footnotes: { unread: PINNED('footnotes (a Note at its marker)') },
    images: { unread: PINNED('images (an Image, a Figure with its caption)') },
    'item-blocks': { unread: UNPINNED('lists, where a block under an item is in its item') },
    'link-words': { unread: PINNED("links: a link's words in a Link, with no title") },
    lists: { unread: PINNED('lists (BulletList, OrderedList and DefinitionList)') },
    marks: { unread: PINNED('marks (Emph, Strong, Underline, Strikeout, Superscript, Subscript and Code)') },
    meta: { unread: PINNED('meta (author, date, description, keywords and lang); the registry writes the blocks alone') },
    parse: { parse: { as: 'json' } },
    quotes: { unread: PINNED('quotes (a BlockQuote, its source a last paragraph)') },
    spans: { unread: 'a Pandoc table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: UNPINNED('blocks it has no form for, written as their plain text in paragraphs') },
    steps: { unread: UNPINNED('steps, written as an OrderedList, each title in bold') },
    terminal: { unread: UNPINNED('terminal blocks (the title in bold, each code block a CodeBlock)') },
    title: { unread: PINNED('title and lang (in the meta); the registry writes the blocks alone') },
    words: { unread: "JSON writes a line end inside a code block's string as \\n, which the word test reads as part of the next word; packages/text/pandoc-json-writer.test.mjs reads each word back" },
  },
};
