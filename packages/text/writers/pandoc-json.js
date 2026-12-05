// SPDX-License-Identifier: Apache-2.0
// toPandocJson: a PortableDoc document as Pandoc's JSON AST (api 1.23, as pandoc 3 writes it), which
// `pandoc -f json` turns into Word, LaTeX, EPUB or any Pandoc output with no Markdown between. Meta title,
// author, date, lang, description and keywords; Header with its anchor as the id; Para of Str and Space
// with Emph, Strong, Underline, Strikeout, Superscript, Subscript, Code, Link, Image and Math; a footnote
// as a Note at its marker; BulletList, OrderedList and DefinitionList; BlockQuote; CodeBlock with its
// language as the class; Table; a captioned image as a Figure; a callout as a Div of its tone with a
// title attribute; HorizontalRule. Any other block keeps its words as Para. Each field is read as
// toTei reads it. The AST is built as objects and serialised by JSON.stringify, so doc text cannot break
// out of its string; every piece of it goes through esc first. Pandoc is never run, nothing is fetched.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { numberText } from '../number-text.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What no Pandoc output can hold (a control character, a lone surrogate) is the replacement character.
const NOT_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
/** Doc text as a Pandoc string holds it: the one escape every piece of doc text goes through; JSON.stringify quotes the rest. */
const esc = (s) => str(s).replace(NOT_TEXT, '\ufffd');
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const node = (t, c) => (c === undefined ? { t } : { t, c });
const attr = (id = '', classes = [], pairs = []) => [id, classes, pairs];
const NO_NOTES = { notes: [], placed: new Set() };

// A footnote marker, or the too-deep notice, which stays one Str so a reader finds it whole.
const PIECES = new RegExp(`(\\[\\d+\\]|${TOO_DEEP})`);
/** Text as Str and Space, a line end a LineBreak; a marker [n] of a note the doc holds is that Note, once. */
function words(s, c = NO_NOTES) {
  const out = [];
  esc(s).split(PIECES).forEach((part, i) => {
    if (part === TOO_DEEP) {
      out.push(node('Str', TOO_DEEP));
      return;
    }
    const n = i % 2 ? Number(part.slice(1, -1)) : 0;
    if (n >= 1 && c.notes[n - 1] && !c.placed.has(n)) {
      c.placed.add(n);
      out.push(node('Note', [node('Para', words(c.notes[n - 1]))]));
      return;
    }
    for (const w of part.split(/(\s+)/)) if (w !== '') out.push(/^\s/.test(w) ? node(w.includes('\n') ? 'LineBreak' : 'Space') : node('Str', w));
  });
  return out;
}
const isGap = (x) => x.t === 'Space' || x.t === 'LineBreak';
/** Inlines as a block holds them: no gap at either end, one Space for a run of them. */
function tidy(list) {
  const out = [];
  for (const x of list) if (!(isGap(x) && (out.length === 0 || isGap(out.at(-1))))) out.push(x);
  while (out.length && isGap(out.at(-1))) out.pop();
  return out;
}
const flat = (list) => list.map((x) => (x.t === 'LineBreak' ? node('Space') : x));
const para = (list, t = 'Para') => (tidy(list).length ? [node(t, tidy(list))] : []);
const bold = (s) => (nonblank(s) ? [node('Para', [node('Strong', words(oneLine(str(s))))])] : []);
const code = (s) => node('Code', [attr(), esc(s)]);
const math = (tex, display = false) => node('Math', [node(display ? 'DisplayMath' : 'InlineMath'), esc(tex)]);

/* ── inline: the plain-text writer's leaves (inline.js flatten), as toTei reads them ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const WRAP = { bold: 'Strong', strong: 'Strong', italic: 'Emph', em: 'Emph', underline: 'Underline', strike: 'Strikeout', s: 'Strikeout', strikethrough: 'Strikeout', sup: 'Superscript', superscript: 'Superscript', sub: 'Subscript', subscript: 'Subscript' };
const wrap = (t, list) => (list.some((x) => !isGap(x)) ? [node(t, list)] : list);
// A link to an unsafe address is its words alone.
const link = (url, label) => (url === null ? label : [node('Link', [attr(), label.length ? label : words(url), [esc(url), '']])]);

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
    if (Object.hasOwn(WRAP, name)) wraps.push(WRAP[name]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = isCode ? (text === '' ? [] : [code(text)]) : words(text, c);
  for (const w of wraps) out = wrap(w, out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as Pandoc inlines, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return [node('Str', TOO_DEEP)];
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inline(n, c, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(WRAP, type)) return wrap(WRAP[type], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return codeValue(n) === '' ? [] : [code(codeValue(n))];
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true));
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

/* ── blocks: each handler gives a list of Pandoc blocks, none for a block with nothing to say ── */

const LEVELS = { heading: undefined, h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && Object.hasOwn(LEVELS, str(b.type));
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const heading = (b, c) => para(flat(inline(body(b), c))).map((p) => node('Header', [levelOf(b), attr(c.ids.get(b)), p.c]));

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (WRAP[str(n.type)] === 'Strong' || (n.type === 'text' && asList(n.marks).some((m) => WRAP[markName(m)] === 'Strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// A checklist's item opens with a ballot box, as pandoc reads a task list.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return [];
  if (!ordered && b.task !== true && items.every(isTerm)) return [node('DefinitionList', items.map((it) => [words(oneLine(inlineText(itemContent(it)))), [blocks(it.children, c)]]))];
  const box = (it) => (b.task === true ? [node('Str', isMap(it) && it.checked === true ? '\u2612' : '\u2610'), node('Space')] : []);
  const inner = (it) => para(box(it).concat(inline(itemContent(it), c)), 'Plain').concat(blocks(listChildren(it), c));
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return [ordered ? node('OrderedList', [[start, node('Decimal'), node('Period')], items.map(inner)]) : node('BulletList', items.map(inner))];
}

// A Div of the tone (an alias as its tone) with the title as an attribute, led by a title Div as
// pandoc 3 writes a callout so its outputs show it; then its content and every block of its body.
function callout(b, c) {
  const title = oneLine(nonblank(b.title));
  const head = title ? [node('Div', [attr('', ['title']), [node('Para', words(title))]])] : [];
  const kids = head.concat(para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c));
  return [node('Div', [attr('', [calloutTone(b.tone)], title ? [['title', esc(title)]] : []), kids])];
}

// Steps: a numbered list, each step's title in bold over its blocks; a step with neither is left out.
function steps(b, c) {
  const kept = asList(b.steps).filter(isMap).filter((s) => str(s.title) !== '' || asList(itemOf(s, 'steps.steps[]', 'blocks')).length);
  return kept.length ? [node('OrderedList', [[1, node('Decimal'), node('Period')], kept.map((s) => bold(s.title).concat(blocks(asList(itemOf(s, 'steps.steps[]', 'blocks')), c)))])] : [];
}

function codeBlock(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return [];
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return [node('CodeBlock', [attr('', l ? [l] : []), esc(src)])];
}

const equation = (b) => (str(b.tex).trim() === '' ? [] : [node('Para', [math(str(b.tex).trim(), b.display === true)])]);

// A BlockQuote; its source, when it has one, a last paragraph after a dash.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const inner = para(inline(body(b), c)).concat(cite ? [node('Para', [node('Str', '\u2014'), node('Space')].concat(words(oneLine(cite))))] : []);
  return inner.length ? [node('BlockQuote', inner)] : [];
}

// An image in a Para, or with a caption a Figure; its size in pixels as attributes. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines([alt, cap].filter(Boolean).join('\n\n'));
  const size = ['width', 'height'].filter((k) => /^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0).map((k) => [k, `${str(b[k]).trim()}px`]);
  const img = node('Image', [attr('', [], size), words(alt), [esc(url), '']]);
  return cap ? [node('Figure', [attr(), [null, [node('Plain', words(cap))]], [node('Plain', [img])]])] : [node('Para', [img])];
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, c, str(b.caption));
  const caption = oneLine(str(b.caption));
  return (isMap(b.child) ? blocks([b.child], c) : []).concat(caption ? [node('Para', [node('Emph', words(caption))])] : []);
}

// A Table in api 1.23's shape: its caption, a default ColSpec a column, the head row, one body, an empty foot.
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  const cell = (x) => [attr(), node('AlignDefault'), 1, 1, para(flat(inline(cellContent(x ?? ''), c)), 'Plain')];
  const row = (r) => [attr(), Array.from({ length: n }, (_, j) => cell(r[j]))];
  const cap = oneLine(caption);
  const cols = Array.from({ length: n }, () => [node('AlignDefault'), node('ColWidthDefault')]);
  return [node('Table', [attr(), [null, cap ? [node('Plain', words(cap))] : []], cols, [attr(), head.length ? [row(head)] : []], [[attr(), 0, [], cells.map(row)]], [attr(), []]])];
}

// The doc's notes are Notes at their markers; a note no marker placed, and another footnote block's notes, a Note in place.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return own.filter((t, i) => !(t === '' || (b === c.notesBlock && c.placed.has(i + 1)))).map((t) => node('Para', [node('Note', [node('Para', words(t))])]));
}

// Plain text as paragraphs: a blank line parts them; a held equation (\u0001n\u0002) its Math.
const lines = (s, maths = []) =>
  s.split(/\n[ \t]*\n\s*/).flatMap((p) => para(p.split(/\u0001(\d+)\u0002/).flatMap((part, i) => (i % 2 ? [math(maths[Number(part)])] : words(part)))));
// Another block: its plain text, each equation in it kept as an inline Math of its TeX.
function fallback(b) {
  const maths = [];
  return lines(heldText(b, esc, (tex) => `\u0001${numberText(maths.push(tex) - 1)}\u0002`), maths);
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
  'code-tabs': (b) => asList(b.tabs).filter(isMap).flatMap((t) => bold(t.label).concat(codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language))),
  diff: (b) => lines([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')).concat(codeBlock(str(b.diff), 'diff')),
  terminal: (b, c) => bold(b.title).concat(blocks(asList(fieldOf(b, 'children')), c), lines(str(b.footer))),
  equation,
  // Tabs and an expandable have no Pandoc form: each label or the summary in bold over its blocks.
  tabs: (b, c) => asList(b.tabs).filter(isMap).flatMap((t) => bold(t.label).concat(blocks(asList(t.blocks), c))),
  expandable: (b, c) => bold(b.summary).concat(blocks(asList(fieldOf(b, 'blocks')), c)),
  image: (b) => image(b),
  figure,
  table: (b, c) => table(b, c),
  footnote,
  divider: () => [node('HorizontalRule')],
};

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return [node('Para', [node('Str', TOO_DEEP)])];
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return [];
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => asList(list).flatMap((b) => block(b, { ...c, depth: c.depth + 1 }));

/** Each top-level heading's anchor as heading-anchors.js gives it (its id, else a slug of its words, -2 once taken); with `slugs` false, only the ids the doc gives. */
function anchors(all, slugs) {
  const ids = new Map();
  const seen = new Set();
  const next = new Map();
  for (const b of all) {
    if (!isHeading(b)) continue;
    const own = typeof b.id === 'string' ? b.id.trim() : '';
    const base = own || slug(inlineText(body(b))) || 'section';
    let a = base;
    for (let n = next.get(base) ?? 2; seen.has(a); n++) {
      a = `${base}-${numberText(n)}`;
      next.set(base, n + 1);
    }
    seen.add(a);
    if (own || slugs) ids.set(b, esc(a));
  }
  return ids;
}

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
/** The meta Pandoc reads, its keys in the order pandoc writes them: authors and keywords a MetaList, the rest MetaInlines. */
function metaOf(doc) {
  const m = isMap(doc.meta) ? doc.meta : {};
  const one = (v) => (oneLine(nonblank(v)) ? { t: 'MetaInlines', c: words(oneLine(nonblank(v))) } : null);
  const many = (vs) => (vs.map(one).filter(Boolean).length ? { t: 'MetaList', c: vs.map(one).filter(Boolean) } : null);
  const lang = typeof m.lang === 'string' && LANG.test(m.lang.trim()) ? one(m.lang) : null;
  const all = { author: many((Array.isArray(m.author) ? m.author : [m.author]).map((a) => (isMap(a) ? a.name : a))), date: one(m.date), description: one(m.description), keywords: many(asList(m.tags)), lang, title: one(doc.title) };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
}

/** The document as Pandoc's JSON AST, one line. `slugs: false` gives a heading only the id the doc gives it. */
export function toPandocJson(doc, { slugs = true } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, notes, notesBlock, placed: new Set(), ids: anchors(all, slugs) };
  const blocksOut = all.flatMap((b) => block(b, c));
  return `${JSON.stringify({ 'pandoc-api-version': [1, 23, 1], meta: isMap(doc) ? metaOf(doc) : {}, blocks: blocksOut })}\n`;
}

export const writer = {
  order: 224,
  format: {
    // Not a playground tab yet. Nothing is fetched or run: the user pipes it to pandoc -f json.
    name: 'pandoc-json', writer: '@portable-doc/text toPandocJson', about: "Pandoc's JSON AST, for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output", key: 'pandoc_json', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toPandocJson(doc),
  },
  registry: [
    // Read raw by the keep tests, as JSON; a heading's id only where the doc gives one, as TEI's row writes it.
    { order: 204, name: 'Pandoc JSON', package: '@portable-doc/text', export: 'toPandocJson', writes: 'pandoc-json', write: (blocks) => ({ output: toPandocJson(blocks, { slugs: false }) }) },
  ],
};

// Where no writers-keep test has a Pandoc JSON reader yet, it is unread and packages/text/pandoc-json-writer.test.mjs pins the form.
const PINNED = (what) => `no Pandoc JSON reader here yet: packages/text/pandoc-json-writer.test.mjs pins its ${what}`;
const UNPINNED = (what) => `no Pandoc JSON reader here yet for its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares and how
// it shows what a test checks. Test-side: render, MCP and the playground read only `writer`.
export const keeps = {
  'Pandoc JSON': {
    anchors: { noAnchors: "no Pandoc JSON reader here yet for a Header's id; packages/text/pandoc-json-writer.test.mjs pins a heading's id" },
    'block-ids': { noAnchors: 'Pandoc JSON writes an id on a top-level Header only; any other block with an id gets no anchor' },
    // A callout is a Div whose first class is its tone, an alias written as the tone it stands for.
    callouts: {
      shows: {
        read: (json) => /\{"t":"Div","c":\[\["[^"]*",\["([a-z]+)"/.exec(json)?.[1],
        kinds: { info: ['info'], success: ['success'], warning: ['warning'], danger: ['danger'], neutral: ['neutral'], loss: ['loss'], peace: ['peace'] },
      },
    },
    code: { unread: PINNED('code (a CodeBlock with the language as its class)') },
    'code-tabs': { unread: UNPINNED('code tabs (each its label in bold over a CodeBlock)') },
    diagrams: { unread: UNPINNED('diagrams, written as their plain text in paragraphs') },
    embeds: { unread: UNPINNED('embeds, written as their plain text in paragraphs') },
    equations: { unread: PINNED('math (Math with InlineMath, or DisplayMath for a displayed one)') },
    escape: { unread: PINNED('escapes (JSON strings, so { } < > " and \\ in doc text stay text)') },
    expandables: { unread: UNPINNED('expandables: Pandoc has no folded block, so the summary is a bold paragraph over its blocks') },
    footnotes: { unread: PINNED('footnotes (a Note at its marker)') },
    images: { unread: PINNED('images (an Image, in a Figure with its caption)') },
    'item-blocks': { unread: UNPINNED('lists, where a block under an item is in that item') },
    'link-words': { unread: PINNED("links: a link's words in a Link, with no title") },
    lists: { unread: PINNED('lists (BulletList, OrderedList and DefinitionList)') },
    marks: { unread: PINNED('marks (Emph, Strong, Underline, Strikeout, Superscript, Subscript and Code)') },
    meta: { unread: PINNED('meta (title, author, date, lang, description and keywords); the registry writes blocks alone') },
    parse: { parse: { as: 'json' } },
    quotes: { unread: PINNED('quotes (a BlockQuote, its source a last paragraph)') },
    spans: { unread: 'a Pandoc table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: UNPINNED('blocks it has no form for, written as their plain text in paragraphs') },
    steps: { unread: UNPINNED('steps, written as an OrderedList, each title in bold') },
    terminal: { unread: UNPINNED('terminal blocks (the title in bold, each code block a CodeBlock)') },
    title: { unread: PINNED("title (the meta's title) and its language (the meta's lang); the registry writes blocks alone") },
    // Read raw, a JSON string's escapes join letters to words (a code line end is \n, so "\nbar" reads as nbar).
    words: { unread: 'JSON escapes a line end in a code string as \\n, so a raw read joins n to the next word; packages/text/pandoc-json-writer.test.mjs reads the strings back and pins every word TEI keeps' },
  },
};
