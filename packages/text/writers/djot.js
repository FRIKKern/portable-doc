// SPDX-License-Identifier: Apache-2.0
// render --format djot: a doc as Djot (djot.net), the light markup Pandoc and djot.js read. Its row of the
// render formats, its registry writer and the writer itself. # headings (an {#id} line over one whose id is
// not the one Djot gives its words), _ * {= ^ ~ {- {+ marks, [words](address), ![alt](src), - 1. and task
// lists, pipe tables with a ^ caption, ``` code, ::: tone divs for callouts, > quotes, $`tex`, *** and [^n]
// notes at the end. Doc text goes through esc, the one escape; every address passes safeUrl.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, codeSpan, fence, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// The doc's notes, and the ones a [n] marker named: set for one call.
let notes = [];
let used = new Set();

/**
 * Text as Djot shows it as written: each markup character and a block-opening line start led by a backslash.
 * A $ the text ends in is led by one too: a code span may come next, and $`x` reads as maths, $ and all.
 * A : right after a ] is led by one too: a line opening [words\]: reads as a reference definition, the
 * paragraph lost.
 */
function esc(s) {
  const raw = str(s);
  const out = raw.replace(/[\\`*_{}[\]^~<>|]|(?<=\]):|:(?=[\w+-]+:)/g, '\\$&');
  return (raw.at(-1) === '$' ? `${out.slice(0, -1)}\\$` : out).replace(/(^|\n)([ \t]*)(?:([#+:(-])|(\d{1,9}|[A-Za-z]|[ivxlcdmIVXLCDM]+)([.)])(?=[ \t\n]|$))/g, (m, nl, sp, mark, n, dot) => `${nl}${sp}${mark ? `\\${mark}` : `${n}\\${dot}`}`);
}
const quoted = (s) => `"${str(s).replace(/\s+/g, ' ').trim().replace(/[\\"]/g, '\\$&')}"`;
// Text with each [n] after a word that names one of the doc's notes as its marker, [^n].
function text(s) {
  return str(s).split(/(\[\d+\])/).map((part, i, parts) => {
    const n = i % 2 ? Number(part.slice(1, -1)) : 0;
    if (!n || !notes[n - 1] || !/[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) return esc(part);
    used.add(n);
    return `[^${n}]`;
  }).join('');
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
// A {- that opens on a key's characters and an = ({-a=b-}, {-_a=b_-}) reads as { } attributes when it is
// alone on its line, a paragraph's whole words lost; its words' first such = is \=, which reads as =.
const KEY = /[\w-]*=/y;
function unkeyed(open, core) {
  const k = open.lastIndexOf('{-');
  if (k === -1) return core;
  const rest = open.length - k - 2;
  KEY.lastIndex = 0;
  const m = KEY.exec(open.slice(k + 2) + core);
  if (!m) return core;
  const at = m[0].length - 1 - rest;
  return `${core.slice(0, at)}\\${core.slice(at)}`;
}
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${unkeyed(open, core)}${close}${s.slice(lead + core.length)}`;
}
const strong = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()<>[\]{}"]/g, (c) => encodeURIComponent(c));
// A space at either edge of a link's or a code's words goes beside it: [ b ](x) and ` b ` read back as b
// alone, so a, then " b ", then c read abc. Words all spaces that write nothing still part the words around them.
const beside = (raw, out) => (out === '' ? (/\s/.test(raw) ? ' ' : '') : `${/^\s/.test(raw) ? ' ' : ''}${out}${/\s$/.test(raw) ? ' ' : ''}`);
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const w = esc(oneLine(str(words)));
  return beside(str(words), url === null ? w : `[${w || esc(url)}](${urlEsc(url)})`);
}
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['*', '*'], em: ['_', '_'], s: ['{-', '-}'], u: ['{+', '+}'], mark: ['{=', '=}'], sup: ['^', '^'], sub: ['~', '~'] };
const WRAPS = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', strike: 's', s: 's', strikethrough: 's', underline: 'u', highlight: 'mark', mark: 'mark', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const wrap = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);
// The words in each of `ws`, the first innermost: wrap after wrap, read once. Each wrap's trim took a pass
// over the whole run, so a long run under many marks took their product; marks are not white space, so the
// run's own trim says where every one of them goes.
function wrapAll(ws, s) {
  if (ws.length === 0) return s;
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const open = ws.map((w) => MARKS[w][0]).reverse().join('');
  const close = ws.map((w) => MARKS[w][1]).join('');
  return `${s.slice(0, lead)}${open}${unkeyed(open, core)}${close}${s.slice(lead + core.length)}`;
}
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : beside(str(v), codeSpan(oneLine(str(v)))));

// A text leaf's words and what its marks make of them.
function leafParts(n, linked) {
  let words = leafValue(n);
  let code = false;
  let href;
  const wraps = [];
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const name = markName(raw[i]);
    if (Object.hasOwn(WRAPS, name)) wraps.push(WRAPS[name]);
    else if (name === 'code') code = true;
    else if (name === 'link' && i === firstLink && !linked) href = markAttr(raw[i], 'href');
    else if (name === 'wikilink') words = markAttr(raw[i], 'alias') || words;
    else if (name === 'blockref') words = `^${markAttr(raw[i], 'anchor')}`;
    else if (name === 'tag') words = `#${markAttr(raw[i], 'name')}`;
    else if (name === 'valueref') words = markAttr(raw[i], 'fallback');
  }
  return { words, code, href, wraps };
}

// Each wrap's bit: a run under a mark open around it, or under one mark twice (strong and bold), is written
// in it once, since *a *b* c* reads back as a strong "a *b" and the words " c*".
const BIT = { strong: 1, em: 2, s: 4, u: 8, mark: 16, sup: 32, sub: 64 };

function leaf(n, linked, inside) {
  const { words, code, href, wraps: all } = leafParts(n, linked);
  const wraps = [];
  let seen = inside;
  for (const w of all) {
    if (seen & BIT[w]) continue;
    seen |= BIT[w];
    wraps.push(w);
  }
  return wrapAll(wraps, href !== undefined ? link(href, words) : code ? mono(words) : text(words));
}

// The words of a node Djot writes as a bare code span, no mark or link around it; else null.
function bareCode(n, linked) {
  if (!isMap(n)) return null;
  if (n.type === 'code') return codeValue(n);
  if (n.type !== 'text') return null;
  const { words, code, href, wraps } = leafParts(n, linked);
  return code && href === undefined && wraps.length === 0 ? words : null;
}

// A run of nodes as Djot. Two code spans side by side, `a``b`, read back as one span holding a``b: the
// closer and the next opener make one longer run of backticks. So bare code spans in a row, and any node
// that writes nothing between them, go out as one span of their words. Words that end in ! just before a
// link end in \!: ![words](address) reads as an image, the ! and the link lost ("Wow!" then a link).
function run(nodes, depth, linked, inside) {
  const out = [];
  // Where in `out` the last piece that wrote something is, -1 before one.
  let last = -1;
  const put = (s) => {
    if (s === '') return void out.push(s);
    if (s[0] === '[' && last !== -1 && out[last].at(-1) === '!') out[last] = `${out[last].slice(0, -1)}\\!`;
    last = out.push(s) - 1;
  };
  let code = null;
  const flush = () => {
    // One span of all their words; mono keeps a space they start or end with beside it, as their own spans did.
    if (code !== null) put(mono(code.join('')));
    code = null;
  };
  for (const n of nodes) {
    const words = depth < MAX_VALUE_DEPTH ? bareCode(n, linked) : null;
    if (words !== null) {
      (code ??= []).push(words);
      continue;
    }
    const s = inline(n, depth, linked, inside);
    if (s === '' && code !== null) continue;
    flush();
    put(s);
  }
  flush();
  return out.join('');
}

/** Inline content as Djot, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false, inside = 0) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return run(unwrap(nodes), depth + 1, linked, inside);
  if (!isMap(nodes)) return '';
  const n = nodes;
  const type = str(n.type);
  if (Object.hasOwn(WRAPS, type) && !['sup', 'superscript', 'sub', 'subscript'].includes(type)) {
    const bit = BIT[WRAPS[type]];
    const words = inline(asList(n.children), depth + 1, linked, inside | bit);
    return inside & bit ? words : wrap(WRAPS[type], words);
  }
  switch (type) {
    case 'text': return leaf(n, linked, inside);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? inline(asList(n.children), depth + 1, linked, inside) : link(n.href, inlineText(asList(n.children)));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, inside) : esc(objectText(n));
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
// The id Djot gives a heading of these words: each run of other than ASCII letters, digits and _ a dash.
const djotId = (words) => words.trim().replace(/[\W\s]+/g, '-').replace(/^-|-$/g, '');
function heading(b) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  const id = typeof b.id === 'string' ? b.id.trim() : '';
  const own = /^[\w:-]+$/.test(id) && id !== djotId(oneLine(inlineText(body(b)))) ? `{#${id}}\n` : '';
  return `${own}${'#'.repeat(levelOf(b))} ${words}`;
}

// - or 1. an item, - [ ] or - [x] a task; a nested list and an item's other blocks after a blank line, under its words.
function list(b, c, ordered) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  return join(asList(b.items).map((it, k) => {
    const mark = ordered ? `${start + k}. ` : '- ';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const pad = (s) => s.split('\n').map((l) => (l === '' ? l : ' '.repeat(mark.length) + l)).join('\n');
    const kids = listChildren(it).map((k) => block(k, c)).filter((s) => s !== '').map(pad);
    return [`${mark}${box}${oneLine(inline(itemContent(it)))}`.trimEnd()].concat(kids).join('\n\n');
  }), '\n');
}

// A div of the callout's tone, its label in *strong* first, fenced longer than any div inside it.
function callout(b, c) {
  const inner = join([strong(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  let n = 2;
  for (const f of inner.match(/^[ \t]*:{3,}/gm) ?? []) n = Math.max(n, f.trim().length);
  const f = ':'.repeat(n + 1);
  return `${f} ${calloutTone(b.tone)}\n${inner}\n${f}`;
}

function code(source, lang, title = '') {
  const src = str(source).replace(/^\n+/, '');
  return src.trim() === '' ? '' : join([nonblank(title) ? `{title=${quoted(title)}}` : '', fence(src, lang)], '\n');
}
const equation = (b) => (str(b.tex).trim() === '' ? '' : `${b.display === true ? '$$' : '$'}${codeSpan(oneLine(str(b.tex)))}`);
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`]);
  return t.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
}

const caption = (s) => (nonblank(s) ? effect('_', esc(oneLine(str(s)))) : '');
function image(b, cap = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  return join([url === null ? para(esc(alt)) : `![${esc(alt)}](${urlEsc(url)})`, caption(cap)]);
}
// A pipe table, a |---| row under its head, its caption a ^ line after a blank one.
function table(b, c, cap = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  // Each cell value written once: a keyed table's columns may share a key, so every row holds one value
  // in each of them, and writing it again per column took the value's length times the column count.
  const written = new Map();
  const cell = (v) => {
    if (!written.has(v)) written.set(v, ` ${oneLine(inline(cellContent(v)))} |`);
    return written.get(v);
  };
  const row = (r) => `|${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join('')}`;
  const rows = (head.length ? [row(head), `|${'---|'.repeat(n)}`] : []).concat(cells.map(row));
  return join([rows.join('\n'), nonblank(cap) && `^ ${esc(oneLine(cap))}`]);
}
function figure(b, c) {
  const k = b.child;
  const cap = str(b.caption);
  if (isMap(k) && k.type === 'image') return image(k, cap);
  if (isMap(k) && k.type === 'table' && tableParts(k)) return table(k, c, cap);
  return join([isMap(k) ? blocks([k], c) : '', caption(cap)]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// Notes as [^n]: lines; one no marker names (or another footnote block's) a numbered line.
const noteLines = (list, named) => list.map((t, i) => (t === '' ? '' : named(i + 1) ? `[^${i + 1}]: ${esc(t)}` : `${i + 1}\\. ${esc(t)}`)).filter(Boolean).join('\n\n');
// Another block: its plain text as paragraphs, each equation in it kept as $`TeX`.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p)))), (tex) => `$${codeSpan(tex)}`);
const prose = (b) => para(inline(body(b)));

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading, paragraph: prose, ingress: prose, eyebrow: prose,
  blockquote: (b) => quote(b), quote: (b) => quote(b), pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout, equation, figure, table, image: (b) => image(b), divider: () => '***',
  code: (b) => code(codeSource(b), fieldOf(b, 'lang'), b.filename),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang, t.label) || strong(t.label))),
  diff: (b) => code(str(b.diff), 'diff', [str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')),
  terminal: (b, c) => join([strong(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  expandable: (b, c) => join([strong(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), blocks(asList(t.blocks), c)]))),
  footnote: (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b), () => false)),
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, { ...c, depth: c.depth + 1 }));
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, c)));

/** The document as Djot: the title a # heading (unless the first block says it), the blocks, the notes at the end. */
export function toDjot(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock };
    const parts = [named && !said ? `# ${esc(named)}` : ''].concat(all.map((b) => block(b, c)));
    parts.push(notesBlock ? noteLines(notes, (n) => used.has(n)) : '');
    const written = join(parts);
    return written === '' ? '' : `${written}\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'djot', writer: '@portable-doc/text toDjot', about: 'Djot, the light markup Pandoc and djot.js read', key: 'djot', ending: 'dj', mcp: false, options: [], flags: [],
    write: (doc) => toDjot(doc),
  },
  registry: [
    { order: 209, name: 'Djot', package: '@portable-doc/text', export: 'toDjot', writes: 'djot', write: (blocks) => ({ output: toDjot(blocks) }) },
  ],
};

const PINNED = (what) => `no Djot reader here yet: packages/text/djot-writer.test.mjs pins its ${what}`;
const SETTING = 'a setting; the schema types it as a plain string, so the test cannot tell its kind';
// What each writers-keep test reads of the registry writer: the losses it declares and how Djot shows
// what a test checks. A test-side declaration: render, MCP and the playground read only `writer`.
export const keeps = {
  Djot: {
    anchors: { noAnchors: 'no Djot anchor reader here yet: a heading with its own id gets an {#id} line, which djot-writer.test.mjs pins, and others take the id Djot gives their words' },
    'block-ids': { noAnchors: 'this writer writes an {#id} line over a heading only: a block id is left out, so nothing can link to another block' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` fences with the language, a {title="…"} line for a file name)') },
    'code-tabs': { unread: PINNED('code tabs (each a ``` fence under a {title="…"} line of its label)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text') },
    embeds: { unread: PINNED('links ([words](address) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math (a displayed equation's TeX as $$`TeX`, an inline one's as $`TeX`)") },
    escape: { unread: PINNED('escapes (a backslash before _ * ` [ ] { } ^ ~ < > | and a line start that opens a block)') },
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as [^n], each note a [^n]: line at the end)') },
    images: { unread: PINNED('images (![alt](src), a caption an _emphasised_ line under it)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows a blank line, indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [ ], with no title") },
    lists: { unread: PINNED('lists (- and 1. items, - [ ] and - [x] tasks, nested items indented to their words)') },
    marks: { unread: PINNED('marks (* _ {- -} {+ +} {= =} ^ ~ and `code`)') },
    meta: { noPlace: 'a Djot page has no header for an author, date or summary: Pandoc takes those from its own settings' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on its own last line)') },
    spans: { unread: 'a Djot pipe table has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in *strong*, each code block a ``` fence)') },
    title: { unread: PINNED('title (a # heading, unless the first heading says it)') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', SETTING],
        ['mode', SETTING],
        ['role', SETTING],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
