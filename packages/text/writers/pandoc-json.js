// SPDX-License-Identifier: Apache-2.0
// render --format pandoc-json: a doc as Pandoc's JSON document tree (pandoc-types 1.23), for
// `pandoc -f json` to write as Word, LaTeX, EPUB or any Pandoc output. Its row of the render formats
// (formats.js) and its writer in the registry (scripts/lib/writers.mjs); the writer is here too.
// Meta (title, author, date, lang, description, keywords), Header with the heading's anchor as its
// id, Para of Str and Space, Emph Strong Underline Strikeout Superscript Subscript Code Link Image
// and Math, a Note at each [n] marker, BulletList, OrderedList and DefinitionList, BlockQuote,
// CodeBlock with the language as its class, Table in the 1.23 shape, Figure for a captioned image or
// table, a callout as a Div with its tone as a class and its title as an attribute, HorizontalRule.
// A block with no form here keeps its plain text as Para. The tree is plain objects, and doc text
// reaches the output only as JSON strings through one escape, serialize (JSON.stringify), so no
// word of the doc can end a string or open a node. Nothing is fetched, read or run.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';
import { anchor } from '../heading-anchors.js';

const API = [1, 23, 1];
/** The one escape: the tree as JSON, each string of doc text quoted and escaped by JSON.stringify. */
const serialize = (ast) => `${JSON.stringify(ast)}\n`;
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const attr = (id = '', classes = [], pairs = []) => [id, classes, pairs];
const node = (t, c) => (c === undefined ? { t } : { t, c });
const SPACE = node('Space');
const SOFT = node('SoftBreak');

// The doc's notes, which a [n] after a word writes as a Note, and the ones written: set for one call.
let notes = [];
let used = new Set();
// Each inline equation of a block written as plain text, held by its place in `held` while its words are split.
let held = [];
const HOLD = /\uE000(\d+)\uE001/;

/** A word: Str, with a Note for each [n] after a letter, and a held equation as Math. */
function word(w, withNotes) {
  const out = [];
  const parts = w.split(/(\[\d+\]|\uE000\d+\uE001)/);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p === '') continue;
    const math = HOLD.exec(p);
    const n = i % 2 && !math ? Number(p.slice(1, -1)) : 0;
    if (math && held[Number(math[1])] !== undefined) out.push(node('Math', [node('InlineMath'), held[Number(math[1])]]));
    else if (withNotes && n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1]?.at(-1) ?? '')) {
      used.add(n);
      out.push(node('Note', [node('Para', words(notes[n - 1], false))]));
    } else if (out.at(-1)?.t === 'Str') out.at(-1).c += p;
    else out.push(node('Str', p));
  }
  return out;
}

/** Text as Pandoc inlines: a Str a word, a Space between, a SoftBreak for a line end. */
function words(s, withNotes = true) {
  const out = [];
  for (const part of str(s).split(/(\s+)/)) {
    if (part === '') continue;
    if (/^\s+$/.test(part)) out.push(part.includes('\n') ? SOFT : SPACE);
    else out.push(...word(part, withNotes));
  }
  return out;
}

/** Inlines with no two breaks side by side and none at either end. */
function tidy(list) {
  const out = [];
  for (const n of list) {
    const gap = n.t === 'Space' || n.t === 'SoftBreak';
    if (gap && (out.length === 0 || out.at(-1).t === 'Space' || out.at(-1).t === 'SoftBreak')) continue;
    out.push(n);
  }
  while (out.length && (out.at(-1).t === 'Space' || out.at(-1).t === 'SoftBreak')) out.pop();
  return out;
}

/* ── inline ── */

// A link; a refused address is its words alone. A #section link stays a link, as Pandoc writes one inside the doc.
function link(href, content) {
  const url = safeUrl(href);
  return url === null ? content : [node('Link', [attr(), content, [url, '']])];
}
const code = (v) => (v === '' ? [] : [node('Code', [attr(), v])]);

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: 'Strong', strong: 'Strong', italic: 'Emph', em: 'Emph', underline: 'Underline', u: 'Underline', strike: 'Strikeout', s: 'Strikeout', strikethrough: 'Strikeout', sup: 'Superscript', superscript: 'Superscript', sub: 'Subscript', subscript: 'Subscript', var: 'Emph' };
const wrap = (t, content) => (content.length ? [node(t, content)] : []);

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
  // Spaces at a run's ends stay outside its marks, as Pandoc's readers put them.
  const lead = /^\s/.test(value) && !isCode ? [SPACE] : [];
  const trail = /\S\s+$/.test(value) && !isCode ? [SPACE] : [];
  let out = isCode ? code(value) : tidy(words(value));
  for (const w of wraps) out = wrap(w, out);
  if (url !== undefined) out = link(url, out);
  return [...lead, ...out, ...trail];
}

/** Inline content as Pandoc inlines, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inlines(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return words(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inlines(n, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = () => tidy(inlines(asList(n.children), depth + 1, linked));
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return code(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), tidy(inlines(asList(n.children), depth + 1, true)));
    case 'hardBreak': case 'break': return [node('LineBreak')];
    case 'wikilink': return words((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return words(`^${str(n.anchor)}`);
    case 'tag': return words(`#${str(n.name)}`);
    case 'chip': return words([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return words(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inlines(run, depth + 1, linked) : words(objectText(n));
    }
  }
}
const content = (x) => tidy(inlines(x));
const para = (list) => (list.length ? [node('Para', list)] : []);
const plain = (list) => (list.length ? [node('Plain', list)] : []);
const strongPara = (s) => para(wrap('Strong', tidy(words(oneLine(s), false))));

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
function header(b, c) {
  const list = content(body(b));
  if (!list.length) return [];
  return [node('Header', [rankOf(b), attr(anchor(c.seen, b.id, inlineText(body(b)))), list])];
}

const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'Strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'Strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const under = (list, c) => asList(list).flatMap((k) => block(k, { ...c, depth: c.depth + 1 }));

// BulletList or OrderedList (from its start, Decimal, Period); a list of bold terms over paragraphs as DefinitionList.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return [];
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return [node('DefinitionList', items.map((it) => [tidy(words(oneLine(inlineText(itemContent(it))), false)), [under(it.children, c)]]))];
  }
  const out = items.map((it) => {
    const box = b.task === true ? [node('Str', isMap(it) && it.checked === true ? '☒' : '☐'), SPACE] : [];
    const own = content(itemContent(it));
    return [...plain(own.length ? [...box, ...own] : box.slice(0, 1)), ...under(listChildren(it), c)];
  });
  const start = Number.isSafeInteger(b.start) && b.start >= 1 ? b.start : 1;
  return ordered ? [node('OrderedList', [[start, node('Decimal'), node('Period')], out])] : [node('BulletList', out)];
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const inside = [...para(content(body(b))), ...(cite ? para([node('Str', '—'), SPACE, ...tidy(words(oneLine(cite), false))]) : [])];
  return inside.length ? [node('BlockQuote', inside)] : [];
}

// A Div with the tone as its class and the title as its title attribute: the content, then the body's blocks.
function callout(b, c) {
  const title = oneLine(b.title);
  const inside = [...para(content(body(b))), ...under(isMap(b.slots) ? b.slots.body : [], c)];
  return [node('Div', [attr('', [calloutTone(b.tone)], title ? [['title', title]] : []), inside])];
}

// A CodeBlock, its language (one word) as its class.
function codeBlock(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return [];
  const l = str(lang).trim().split(/\s+/)[0];
  return [node('CodeBlock', [attr('', /^[\w+#.-]{1,40}$/.test(l) ? [l] : []), src])];
}
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? [] : para([node('Math', [node(b.display === true ? 'DisplayMath' : 'InlineMath'), tex])]);
}

const caption = (s) => [null, plain(tidy(words(oneLine(s), false)))];
// An Image: its alt as its words; an unsafe address writes the words alone.
function imageInline(b) {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = tidy(words(oneLine(b.alt), false));
  return url === null ? alt : [node('Image', [attr(), alt, [url, '']])];
}
function figure(b, c) {
  const cap = oneLine(b.caption);
  const child = isMap(b.child) ? b.child : null;
  if (child?.type === 'table' && tableParts(child) !== null) return table(child, cap);
  const inside = child?.type === 'image' ? plain(imageInline(child)) : child ? block(child, { ...c, depth: c.depth + 1 }) : [];
  if (!inside.length && !cap) return [];
  return [node('Figure', [attr(), caption(cap), inside])];
}

// The 1.23 Table: a Caption, a ColSpec each column, a TableHead, one TableBody and an empty TableFoot.
function table(b, cap = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  const cell = (x) => [attr(), node('AlignDefault'), 1, 1, plain(content(cellContent(x ?? '')))];
  const row = (r) => [attr(), Array.from({ length: n }, (_, j) => cell(r[j]))];
  const cols = Array.from({ length: n }, () => [node('AlignDefault'), node('ColWidthDefault')]);
  return [node('Table', [attr(), caption(cap), cols, [attr(), head.length ? [row(head)] : []], [[attr(), 0, [], cells.map(row)]], [attr(), []]])];
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// The notes no [n] marker wrote as a Note, each a [n] paragraph where the footnote block stands.
const noteParas = (list, skip) => list.flatMap((t, i) => (skip(i + 1) ? [] : para([node('Str', `[${i + 1}]`), SPACE, ...(t ? tidy(words(t, false)) : [node('Str', '—')])])));

// Another block: its plain text as paragraphs, each equation in it kept as Math.
function fallback(b) {
  held = [];
  try {
    const text = heldText(b, (t) => t.replace(/[\uE000\uE001]/g, ''), (tex) => `\uE000${held.push(tex) - 1}\uE001`);
    return text.split(/\n[ \t]*\n\s*/).flatMap((p) => para(tidy(words(p.trim()))));
  } finally {
    held = [];
  }
}

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, header])),
  paragraph: (b) => para(content(body(b))),
  ingress: (b) => para(content(body(b))),
  eyebrow: (b) => para(content(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => asList(b.tabs).filter(isMap).flatMap((t) => [...strongPara(t.label), ...codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]),
  diff: (b) => [...para(tidy(words([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '), false))), ...codeBlock(str(b.diff), 'diff')],
  terminal: (b, c) => [...strongPara(b.title), ...under(fieldOf(b, 'children'), c), ...para(tidy(words(str(b.footer), false)))],
  equation,
  expandable: (b, c) => [...strongPara(b.summary), ...under(fieldOf(b, 'blocks'), c)],
  tabs: (b, c) => asList(b.tabs).filter(isMap).flatMap((t) => [...strongPara(t.label), ...under(t.blocks, c)]),
  image: (b) => para(imageInline(b)),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? [c.notesMark] : noteParas(notesOf(b), () => false)),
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

/* ── meta ── */

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const metaInlines = (s) => ({ t: 'MetaInlines', c: tidy(words(oneLine(s), false)) });
const metaList = (list) => ({ t: 'MetaList', c: list.map(metaInlines) });
// The doc's meta as Pandoc's, its keys in the order Pandoc writes them (by name).
function metaOf(doc) {
  if (!isMap(doc)) return {};
  const meta = isMap(doc.meta) ? doc.meta : {};
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => oneLine(isMap(a) ? a.name : typeof a === 'string' ? a : '')).filter(Boolean);
  const keywords = asList(meta.keywords ?? meta.tags).map((k) => (typeof k === 'string' ? oneLine(k) : '')).filter(Boolean);
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? meta.lang.trim() : '';
  const out = {};
  if (names.length) out.author = metaList(names);
  if (typeof meta.date === 'string' && nonblank(meta.date)) out.date = metaInlines(meta.date);
  if (typeof meta.description === 'string' && nonblank(meta.description)) out.description = metaInlines(meta.description);
  if (keywords.length) out.keywords = metaList(keywords);
  if (lang) out.lang = metaInlines(lang);
  if (typeof doc.title === 'string' && nonblank(doc.title)) out.title = metaInlines(doc.title);
  return out;
}

/** The document as Pandoc's JSON: { "pandoc-api-version": [1, 23, 1], meta, blocks }, one line and a line end. */
export function toPandocJson(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    // The footnote block's place, filled once every marker has taken its note.
    const notesMark = { mark: true };
    const c = { depth: 0, seen: new Set(), notesBlock, notesMark };
    const blocks = all.flatMap((b) => block(b, c)).flatMap((b) => (b === notesMark ? noteParas(notes, (n) => used.has(n)) : [b]));
    return serialize({ 'pandoc-api-version': API, meta: Array.isArray(doc) ? {} : metaOf(doc), blocks });
  } finally {
    notes = [];
    used = new Set();
  }
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. Nothing is run: the user pipes it to pandoc -f json.
    name: 'pandoc-json', writer: '@portable-doc/text toPandocJson', about: "Pandoc's JSON document tree, for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output", key: 'pandoc_json', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toPandocJson(doc),
  },
  registry: [
    // Pandoc's JSON tree: a doc's words are Str strings among the node names, read by pandoc, not by eye.
    { order: 219, name: 'Pandoc JSON', package: '@portable-doc/text', export: 'toPandocJson', writes: 'pandoc-json', write: (blocks) => ({ output: toPandocJson(blocks) }) },
  ],
};

// Where no writers-keep test has a reader for Pandoc's JSON yet, it is unread and packages/text/pandoc-json-writer.test.mjs pins the tree.
const PINNED = (what) => `no Pandoc JSON reader here yet: packages/text/pandoc-json-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'Pandoc JSON': {
    anchors: { noAnchors: "no anchor reader for Pandoc's JSON here yet: packages/text/pandoc-json-writer.test.mjs pins each Header's id, the anchor anchors.js gives" },
    'block-ids': { noAnchors: "the Pandoc JSON writer gives a block other than a heading no id, so no link can reach it" },
    callouts: { unread: PINNED('callouts (a Div, the tone as its class and the title as its title attribute, the content then the body)') },
    code: { unread: PINNED('code (a CodeBlock, the language as its class); JSON writes a line end as \\n, which a word reader would join to the next word') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in Strong over its CodeBlock') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a CodeBlock or as its plain text') },
    embeds: { unread: PINNED('links (a Link with the address, the words only for a refused address)') },
    equations: { unread: PINNED('math (Math, InlineMath or DisplayMath, the TeX as written)') },
    escape: { unread: PINNED('escape: every string goes through JSON.stringify, so { } < > " \\ stay text') },
    expandables: { unread: PINNED('expandables (the summary in Strong over its blocks)') },
    footnotes: { unread: PINNED('footnotes (a Note at each [n] marker after a word, a note no marker names as a [n] paragraph)') },
    images: { unread: PINNED('images (an Image with its alt as words, a captioned one as a Figure)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item follow its Plain in the item') },
    'link-words': { unread: PINNED("links: a link's words are the Link's inlines, its address apart") },
    lists: { unread: PINNED('lists (BulletList, OrderedList from its start with Decimal and Period, ☐ and ☒ boxes, DefinitionList for bold terms)') },
    marks: { unread: PINNED('marks (Strong Emph Underline Strikeout Superscript Subscript Code)') },
    meta: { unread: PINNED('meta (title, author as a MetaList, date, lang, description and keywords); the registry writes the blocks alone') },
    parse: { parse: { as: 'json' } },
    quotes: { unread: PINNED('quotes (a BlockQuote, the source as a last paragraph after a dash)') },
    spans: { unread: 'a Pandoc Table written here has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for (stats, cards, columns and the rest), written as their plain text in Para, their shape dropped') },
    steps: { unread: PINNED("steps, written as plain text's numbered lines in Para, not an OrderedList") },
    terminal: { unread: PINNED('terminal blocks (the title in Strong, each code block a CodeBlock)') },
    title: { unread: PINNED("title and language (meta title and lang); the registry writes the blocks alone") },
    words: { unread: PINNED('words: JSON writes a line end in code as \\n and a quote as \\", which a word reader would join to a word') },
  },
};
