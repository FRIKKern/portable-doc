// SPDX-License-Identifier: Apache-2.0
// render --format moinmoin: a doc as MoinMoin 1.9 wiki text, for a team's MoinMoin wiki. = to =====
// headings with matching closers, '''bold''' ''italic'' __underline__ `code` ^sup^ ,,sub,, and --(strike)--,
// [[url|words]] links and [[slug|words]] for another doc, {{attachment:name|alt}} and {{url|alt}} images,
// * and 1. lists one space in and nested by indent, term:: definition lists, || tables with bold head
// cells, {{{#!highlight lang code, quotes as indented paragraphs, a callout as a {{{#!wiki tone block,
// ---- and <<TableOfContents>>. Doc text goes through one escape, esc: a run holding MoinMoin markup is
// wrapped in {{{ }}} (in ` ` when it holds a brace), and a CamelCase word gets a ! so it is no page link.
// A heading's words MoinMoin shows as written. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A run of signs holding markup: '' __ ,, ^ ` { } < > [[ ]] || :: ~- ~+ -~ +~ --( )-- ----, a ! before a
// capital (MoinMoin's own escape), and the : of attachment:, inline: and drawing: (links in text).
// The ASCII signs only, so a run never parts an accent or an emoji from its letter.
const SIGNS = '[!-/:-@[-`{-~]*';
const MARKUP = new RegExp(`${SIGNS}(?:''|__|,,|[\\^\`{}<>]|\\[\\[|\\]\\]|\\|\\||::|~[-+]|[-+]~|--\\(|\\)--|-{4}|!(?=\\p{Lu}))${SIGNS}|(?<=(?<![\\p{L}\\p{N}])(?:attachment|inline|drawing)):`, 'gu');
// A CamelCase word, which MoinMoin would link as a page name.
const CAMEL = /(?<![\p{L}\p{N}_/!])\p{Lu}[\p{Ll}\p{N}]+\p{Lu}[\p{L}\p{N}]*/gu;
// A run shown as written: in {{{ }}}, or in ` ` when it holds a brace, a run of ` in {{{ }}} beside it.
const literal = (run) => (!/[{}]/.test(run) ? `{{{${run}}}}` : run.replace(/`+|[^`]+/g, (p) => (p[0] === '`' ? `{{{${p}}}}` : `\`${p}\``)));
/** Text as MoinMoin shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(MARKUP)) {
    out += t.slice(at, m.index).replace(CAMEL, '!$&') + literal(m[0]);
    at = m.index + m[0].length;
  }
  return out + t.slice(at).replace(CAMEL, '!$&');
};
// A line that would open a heading or a comment shows its first signs as written.
const atStart = (l) => l.replace(/^[=#]+/, literal);
// An indented line that would open a list item shows its marker as written.
const noItem = (l) => l.replace(/^(?:\*|\d+\.|[aAiI]\.)(?=\s|$)/, literal);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark on escaped text, its spaces outside it.
function mark([open, close = open], s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const BOLD = ["'''"];
const ITALIC = ["''"];
const bold = (s) => (nonblank(s) ? mark(BOLD, esc(oneLine(str(s)))) : '');
// `code` as written, {{{code}}} when it holds a `, else its escaped words.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return !s.includes('`') ? `\`${s}\`` : !/[{}]/.test(s) ? `{{{${s}}}}` : esc(s);
}

/* ── inline ── */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// What a link or image target cannot hold, encoded.
const enc = (s) => s.replace(/[\s|[\]{}<>"]/g, (c) => encodeURIComponent(c));
const base = (path) => path.replace(/[?#].*$/, '').split('/').filter(Boolean).pop() ?? '';
// A link's target: an address as is, a #part, another doc (./ns/page.json#part) as its page ns/page#part,
// another relative file as an attachment of the page; null for one safeUrl refuses, /root and ?query.
function target(href) {
  const url = safeUrl(str(href).trim());
  if (url === null) return null;
  const doc = /^(?:\.\/)?([^?#:]*?)\.json(#.*)?$/i.exec(url);
  if (doc) return enc(`${doc[1]}${doc[2] ?? ''}`);
  if (url.startsWith('#') || SCHEME.test(url)) return enc(url);
  return /^\.\.?\//.test(url) && base(url) !== '' ? `attachment:${enc(base(url))}` : null;
}
// [[target|words]]: MoinMoin shows link words as written, so words it would misread put the link after them.
function wikiLink(to, words) {
  const w = oneLine(words);
  if (to === null) return esc(w);
  if (w === '') return `[[${to}]]`;
  return /[|\]]|^\{\{/.test(w) ? `${esc(w)} ([[${to}]])` : `[[${to}|${w}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = {
  bold: BOLD, strong: BOLD, italic: ITALIC, em: ITALIC, underline: ['__'], u: ['__'],
  strike: ['--(', ')--'], s: ['--(', ')--'], strikethrough: ['--(', ')--'], sup: ['^'], superscript: ['^'], sub: [',,'], subscript: [',,'],
};

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const name = markName(raw[i]);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(raw[i], 'href'); }
    else if (name === 'wikilink') text = markAttr(raw[i], 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(raw[i], 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(raw[i], 'name')}`;
    else if (name === 'valueref') text = markAttr(raw[i], 'fallback');
  }
  let out = url !== undefined ? wikiLink(target(url), text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = mark(w, out);
  return out;
}

/** Inline content as MoinMoin, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
    case 'link': return linked ? kids() : wikiLink(target(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '<<BR>>';
    case 'wikilink': {
      const page = oneLine(str(n.target));
      const words = (str(n.alias) || inlineText(n.children) || page).trim();
      return page === '' || linked ? esc(words) : wikiLink(enc(page), words);
    }
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node no writer knows: every word it holds.
      if (Array.isArray(n.children)) return kids();
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
// MoinMoin has five levels: a sixth is written as the fifth.
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? Math.min(n, 5) : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
// == words ==: MoinMoin shows a heading's words as written, so they are its plain text.
function heading(b) {
  const t = oneLine(inlineText(body(b)));
  const eq = '='.repeat(levelOf(b));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: term:: words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).map((it) => `${pad}${oneLine(esc(inlineText(itemContent(it))))}:: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd());

// One line an item, one space in, * or 1. (1.#n for a start other than 1); an item's lists one marker's
// width further in, its other blocks as their words on the lines under it; a checklist's box ☐ or ☒.
function list(b, c, ordered, pad = ' ') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, pad).join('\n');
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return items.map((it, i) => {
    const marker = ordered ? (i === 0 && start !== 1 ? `1.#${start}` : '1.') : '*';
    const inner = pad + ' '.repeat(marker.length + 1);
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const out = [`${pad}${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, inner) : oneLine(k.type === 'paragraph' ? inline(body(k)) : fallback(k));
      if (s !== '') out.push(LIST_TYPES.includes(k.type) ? s : `${inner}${s}`);
    }
    return out.join('\n');
  }).join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, pad) => (c.depth + 1 >= MAX_DEPTH ? `${pad}${esc(TOO_DEEP)}` : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), pad));

// {{{ … }}} on lines of their own, with one more brace than the longest run of braces inside, so none ends it.
function braced(head, inner) {
  const n = [...inner.matchAll(/\{+|\}+/g)].reduce((most, m) => Math.max(most, m[0].length), 2) + 1;
  return `${'{'.repeat(n)}${head}\n${inner}\n${'}'.repeat(n)}`;
}
// A language MoinMoin's highlight parser can name: letters, digits and + - _ . #.
const langOf = (b) => (/^[A-Za-z0-9+#._-]+$/.test(str(b.lang).trim()) ? str(b.lang).trim() : '');
function code(source, lang = '') {
  const s = str(source).replace(/\n+$/, '').replace(/^\n+/, '');
  return s.trim() === '' ? '' : braced(lang ? `#!highlight ${lang}` : '', s);
}
// A callout's MoinMoin class: its tone when that is one (note, tip, caution, important, warning), else its tone's.
const CLASSES = new Set(['note', 'tip', 'caution', 'important', 'warning']);
const TONE_CLASS = { info: 'note', neutral: 'note', success: 'tip', peace: 'tip', warning: 'caution', danger: 'important', loss: 'important' };
const classOf = (tone) => (CLASSES.has(str(tone).trim().toLowerCase()) ? str(tone).trim().toLowerCase() : TONE_CLASS[calloutTone(tone)]);
// {{{#!wiki caution: the tone's label (and title) in bold, its words, then the blocks of its body.
const callout = (b, c) => braced(`#!wiki ${classOf(b.tone)}`, join([bold(calloutLabel(b)), lines(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]));
// A quote's paragraphs one space in, its source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const words = lines(join([inline(body(b)), cite && `— ${esc(oneLine(cite))}`], '\n'));
  return words.split('\n').map((l) => (l === '' ? '' : ` ${noItem(l)}`)).join('\n');
}
// {{attachment:name|alt}} for a file beside the doc, {{url|alt}} for an address; alt text MoinMoin would
// misread, and a caption, as words under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const words = (both) => lines(join([both ? esc(alt) : '', mark(ITALIC, esc(oneLine(str(caption))))]));
  if (url === null || url.startsWith('#') || url.startsWith('?')) return lines(join([esc(alt), esc(oneLine(str(caption)))]));
  const to = SCHEME.test(url) ? enc(url) : `attachment:${enc(base(url))}`;
  const clean = alt !== '' && !/[|{}]/.test(alt);
  return join([`{{${to}${clean ? `|${alt}` : ''}}}`, words(!clean)]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark(ITALIC, esc(oneLine(str(b.caption))))]);
}
// || cell || cell ||, the head's cells in bold.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, bolded) => `|| ${Array.from({ length: n }, (_, j) => {
    const s = oneLine(inline(cellContent(r[j] ?? '')));
    return bolded ? mark(BOLD, s) : s;
  }).join(' || ')} ||`;
  return [...(head.length ? [row(head, true)] : []), ...cells.map((r) => row(r, false))].join('\n');
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => ` 1. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// <<TableOfContents>>: MoinMoin fills it from the page's headings, to the block's depth when it names one.
const toc = (b) => `<<TableOfContents${Number.isSafeInteger(b.depth) && b.depth >= 1 && b.depth <= 6 ? `(${b.depth})` : ''}>>`;
// A block MoinMoin has no form for: its plain text as paragraphs, each equation in it as its TeX in `code`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => lines(inline(body(b))),
  ingress: (b) => lines(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, isOrdered(b))])),
  callout,
  code: (b) => code(codeSource(b), langOf(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), langOf(t))]))),
  equation: (b) => (b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks: MoinMoin 1.9 cannot fold.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  toc,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).replace(/\s+$/, '').replace(/^\n+/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as MoinMoin 1.9 text: the title as a bold lead line (none when the first heading says it), the blocks, then the doc's notes. */
export function toMoinMoin(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 237,
  format: {
    // Not a playground tab yet.
    name: 'moinmoin', writer: '@portable-doc/text toMoinMoin', about: 'MoinMoin 1.9 wiki text, for a page of a MoinMoin wiki', key: 'moinmoin', ending: 'moin', mcp: true, options: [], flags: [],
    write: (doc) => toMoinMoin(doc),
  },
  registry: [
    // MoinMoin: its {{{ }}} and ! escapes part markup, never words.
    { order: 217, name: 'MoinMoin', package: '@portable-doc/text', export: 'toMoinMoin', writes: 'moinmoin', write: (blocks) => ({ output: toMoinMoin(blocks) }) },
  ],
};

// Where no writers-keep test has a MoinMoin reader yet, it is unread and packages/text/moinmoin-writer.test.mjs pins the form.
const PINNED = (what) => `no MoinMoin reader here yet: packages/text/moinmoin-writer.test.mjs pins its ${what}`;
// Blocks MoinMoin has no form for keep their words as paragraphs.
const PLAIN = (what) => `MoinMoin has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  MoinMoin: {
    anchors: { noAnchors: 'MoinMoin makes a heading\'s anchor from its words: a heading gets no id of its own, and a #link is [[#id|words]]' },
    'block-coverage': {
      excused: [['toc', "written as <<TableOfContents>>, which MoinMoin fills from the page's own headings, so the items' words are not written"]],
    },
    'block-ids': { noAnchors: 'MoinMoin text written here gives no block an anchor: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{#!highlight lang on lines of their own, more braces than any run inside)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ }}} block') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which MoinMoin 1.9 has none of by default: a displayed equation's TeX in a {{{ }}} block, an inline one's in `code`") },
    escape: { unread: PINNED('escapes (a run holding markup in {{{ }}} or ` `, a ! before a CamelCase word)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; MoinMoin 1.9 cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ({{attachment:name|alt}} for a file, {{url|alt}} for an address)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is its words on one line at the item's indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[target|words]], with no title") },
    lists: { unread: PINNED('lists (* and 1. one space in, nested by indent, term:: definitions, ☐ and ☒ boxes)') },
    marks: { unread: PINNED("marks (''' '' __ ` ^ ,, and --( )--)") },
    meta: { noPlace: "a wiki page's history holds who wrote it and when; MoinMoin text has no header for it" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as paragraphs one space in, the source after a dash)') },
    spans: { unread: 'a MoinMoin table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\d+\. /m,
    },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it); MoinMoin text has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
