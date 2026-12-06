// SPDX-License-Identifier: Apache-2.0
// render --format djot: a doc as Djot (djot.net), the light markup Pandoc and djot.js read. Its row of the
// render formats and its writer in the registry; the writer, toDjot, is here too.
//   {#id} / # to ######          headings, an {#id} line over one whose id is not the one Djot gives its words
//   _i_ *b* `c` {=mark=} ^sup^ ~sub~ {-del-} {+ins+}   marks; [words](address) ![alt](src)
//   - item  1. item  - [ ] task  nested lists after a blank line, under their item's words
//   | a | b |  then  ^ caption   a pipe table, its figure's caption on a ^ line
//   ``` lang                     code, a {title="…"} line over it for its file name
//   ::: warning … :::            a callout, a div of its tone, its label in *strong* first
//   > quote  *** divider  $`tex` $$`tex` math  [^n] markers, the notes as [^n]: lines at the end
// Doc text goes through esc, the one escape: every character Djot reads as markup (_ * ` [ ] { } ^ ~
// < > | \ and a :symbol:) and a line start that would open a block (# - + : ( and a list number) is led
// by a backslash, so no doc text becomes a mark, an attribute, raw markup or a block. Every address
// passes safeUrl. Nothing is fetched or read; the same doc writes the same text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, codeSpan, fence, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What the doc's [n] markers may name, and the notes a marker named: set for one call.
let notes = [];
let used = new Set();

/** Text as Djot shows it as written: its markup characters and a block-opening line start led by a backslash. */
function esc(s) {
  const out = str(s).replace(/[\\`*_{}[\]^~<>|]|:(?=[\w+-]+:)/g, '\\$&');
  // A line opening a heading, item, definition or thematic break (# - + :), or a numbered or lettered item (1. a) (i)).
  return out.replace(/(^|\n)([ \t]*)(?:([#+:(-])|(\d{1,9}|[A-Za-z]|[ivxlcdmIVXLCDM]+)([.)])(?=[ \t\n]|$))/g, (m, nl, sp, mark, n, dot) => `${nl}${sp}${mark ? `\\${mark}` : `${n}\\${dot}`}`);
}
/** An attribute's "value": one line, its \ and " escaped. */
const quoted = (s) => `"${str(s).replace(/\s+/g, ' ').trim().replace(/[\\"]/g, '\\$&')}"`;

/** Text with each [n] after a word that names one of the doc's notes as its marker, [^n]. */
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  return parts.map((part, i) => {
    const n = i % 2 ? Number(part.slice(1, -1)) : 0;
    if (!n || !notes[n - 1] || !/[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) return esc(part);
    used.add(n);
    return `[^${n}]`;
  }).join('');
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed, a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const strong = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()<>[\]{}"]/g, (c) => encodeURIComponent(c));
/** [words](address) for a safe address; else the words alone. */
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const w = esc(oneLine(str(words)));
  if (url === null) return w;
  return `[${w || esc(url)}](${urlEsc(url)})`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['*', '*'], em: ['_', '_'], s: ['{-', '-}'], u: ['{+', '+}'], mark: ['{=', '=}'], sup: ['^', '^'], sub: ['~', '~'] };
const wrap = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);
// Code on one line; code of only spaces a space, so the words around it stay apart.
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : codeSpan(oneLine(str(v))));

function leaf(n, linked) {
  let words = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': wraps.push('u'); break;
      case 'highlight': case 'mark': wraps.push('mark'); break;
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) href = markAttr(m, 'href'); break;
      case 'wikilink': words = markAttr(m, 'alias') || words; break;
      case 'blockref': words = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': words = `#${markAttr(m, 'name')}`; break;
      case 'valueref': words = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = href !== undefined ? link(href, words) : code ? mono(words) : text(words);
  for (const w of wraps) out = wrap(w, out);
  return out;
}

/** Inline content as Djot, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrap('strong', kids());
    case 'em': case 'italic': return wrap('em', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('s', kids());
    case 'underline': return wrap('u', kids());
    case 'highlight': case 'mark': return wrap('mark', kids());
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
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
    const kids = asList(listChildren(it)).map((k) => pad(block(k, c)));
    return join([`${mark}${box}${oneLine(inline(itemContent(it)))}`.trimEnd(), ...kids]);
  }), '\n');
}

// A div of the callout's tone, its label (and title) in *strong* first, fenced longer than any div inside it.
function callout(b, c) {
  const inner = join([strong(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  const longest = (inner.match(/^[ \t]*:{3,}/gm) ?? []).reduce((m, f) => Math.max(m, f.trim().length), 2);
  const f = ':'.repeat(longest + 1);
  return `${f} ${calloutTone(b.tone)}\n${inner}\n${f}`;
}

// ``` fences longer than any backtick run inside, with the language, a {title="…"} line over them when titled.
function code(source, lang, title = '') {
  const src = str(source).replace(/^\n+/, '');
  if (src.trim() === '') return '';
  return join([nonblank(title) ? `{title=${quoted(title)}}` : '', fence(src, lang)], '\n');
}

function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return `${b.display === true ? '$$' : '$'}${codeSpan(oneLine(tex))}`;
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`]);
  return t.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
}

const caption = (s) => (nonblank(s) ? effect('_', esc(oneLine(str(s)))) : '');
// ![alt](src), its caption an _emphasised_ line under it; an unsafe address is its words alone.
function image(b, cap = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  if (url === null) return join([para(esc(alt)), caption(cap)]);
  return join([`![${esc(alt)}](${urlEsc(url)})`, caption(cap)]);
}

// A pipe table, a |---| row under its head, its caption a ^ line after a blank one.
function table(b, c, cap = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${oneLine(inline(cellContent(r[j] ?? '')))} |`).join('')}`;
  const rows = [...(head.length ? [row(head), `|${'---|'.repeat(n)}`] : []), ...cells.map(row)].join('\n');
  return join([rows, nonblank(cap) && `^ ${esc(oneLine(cap))}`]);
}

function figure(b, c) {
  const k = b.child;
  const cap = str(b.caption);
  if (isMap(k) && k.type === 'image') return image(k, cap);
  if (isMap(k) && k.type === 'table' && tableParts(k)) return table(k, c, cap);
  return join([isMap(k) ? blocks([k], c) : '', caption(cap)]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes as [^n]: lines, a note no marker names a numbered line; another footnote block's notes are numbered lines.
const noteLines = (list, named) => list.map((t, i) => (t === '' ? '' : named(i + 1) ? `[^${i + 1}]: ${esc(t)}` : `${i + 1}\\. ${esc(t)}`)).filter(Boolean).join('\n\n');
const footnote = (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b), () => false));

// Another block: its plain text as paragraphs, each equation in it kept as $`TeX`.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p)))), (tex) => `$${codeSpan(tex)}`);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang'), b.filename),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang, t.label) || strong(t.label))),
  diff: (b) => code(str(b.diff), 'diff', [str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')),
  terminal: (b, c) => join([strong(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([strong(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '***',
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

/**
 * The document as Djot: the title as its level 1 heading (unless the first block is a heading saying
 * it), then the blocks. Each [n] after a word that names one of the doc's notes is its marker [^n], the
 * notes [^n]: lines at the end.
 */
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
    const out = all.map((b) => block(b, c));
    const written = join([named && !said ? `# ${esc(named)}` : '', ...out, notesBlock ? noteLines(notes, (n) => used.has(n)) : '']);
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
    name: 'djot', writer: '@portable-doc/text toDjot', about: 'Djot, the light markup Pandoc and djot.js read', key: 'djot', ending: 'dj', mcp: true, options: [], flags: [],
    write: (doc) => toDjot(doc),
    readme: [
      '- `--format djot -o page.dj` writes the doc as Djot, the light markup Pandoc',
      '  and djot.js read: `#` headings (an `{#id}` line over one whose id is not',
      '  the one Djot gives its words), `_` `*` `{=` `^` `~` `{-` marks, links and',
      '  images, nested lists and task items, pipe tables with a `^` caption line,',
      '  code fences with the language, `>` quotes, callouts as `:::` divs of their',
      '  tone, `[^n]` footnotes with the notes at the end, `***` dividers and',
      '  `` $`…` `` math. Doc text Djot would read as markup is escaped.',
    ].join('\n'),
  },
  registry: [
    // Djot: a backslash before each markup character of doc text parts no word.
    { order: 209, name: 'Djot', package: '@portable-doc/text', export: 'toDjot', writes: 'djot', write: (blocks) => ({ output: toDjot(blocks) }) },
  ],
};

// Where no writers-keep test has a Djot reader yet, it is unread and packages/text/djot-writer.test.mjs pins the form.
const PINNED = (what) => `no Djot reader here yet: packages/text/djot-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Djot: {
    anchors: { noAnchors: 'no Djot anchor reader here yet: a heading with its own id gets an {#id} line, which djot-writer.test.mjs pins, and others take the id Djot gives their words' },
    'block-ids': { noAnchors: 'this writer writes an {#id} line over a heading only: a block id is left out, so nothing can link to another block' },
    // A div of the callout's tone (::: warning), the tone's label in *strong* first, then its title after a dash.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` fences with the language, a {title="…"} line for a file name)') },
    'code-tabs': { unread: PINNED('code tabs (each a ``` fence under a {title="…"} line of its label)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text') },
    embeds: { unread: PINNED('links ([words](address) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math (a displayed equation's TeX as $$`TeX`, an inline one's as $`TeX`)") },
    escape: { unread: PINNED('escapes (a backslash before _ * ` [ ] { } ^ ~ < > | and a line start that opens a block)') },
    // The summary a strong line, indented to its item's words in a list.
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as [^n], each note a [^n]: line at the end, a note no marker names a numbered line)') },
    images: { unread: PINNED('images (![alt](src), a caption an _emphasised_ line under it)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows a blank line, indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [ ], with no title") },
    lists: { unread: PINNED('lists (- and 1. items, - [ ] and - [x] tasks, nested items after a blank line, indented to their words)') },
    marks: { unread: PINNED('marks (* _ {- -} {+ +} {= =} ^ ~ and `code`)') },
    meta: { noPlace: 'a Djot page has no header for an author, date or summary: Pandoc takes those from its own settings' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on its own last line)') },
    spans: { unread: 'a Djot pipe table has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, the dot escaped, so the numbers show as written.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in *strong*, each code block a ``` fence)') },
    title: { unread: PINNED('title (a # heading, unless the first heading says it)') },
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
