// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: a doc as txt2tags markup (.t2t), which the txt2tags tool turns into man pages,
// LaTeX and HTML. Three header lines (title, author, date; an empty first line when there is no title),
// = to ===== headings with [anchor] when the heading has an id, **bold** //italic// __underline__ --strike--
// ``mono``, [words url] links, [src] images, - + and : lists nested by indent and closed by an empty item,
// || and | tables, ``` code areas, tab-indented quotes, a callout as a quote with its tone in bold, and 20
// dashes. Doc text goes through one escape, esc: each run txt2tags reads as a mark is wrapped in "" raw marks.
// This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Runs txt2tags reads as marks anywhere in a line: ** // __ -- `` (and longer), [ ], and %% (a macro).
const MARKS = /\*{2,}|\/{2,}|_{2,}|-{2,}|`{2,}|%{2,}|[[\]]/g;
// A line opening with one of these would be a heading, a comment, a list item or a table row.
const LINE_START = /^(?:[=%]|[+\-:|](?=\s|$))/;
const ZWSP = '\u200b';
/**
 * Text as txt2tags shows it as written: the one escape every word of the doc goes through. Each risky run
 * is wrapped in "" raw marks; "" and '' (raw and tagged marks, which "" cannot wrap) get a zero-width space
 * between their quotes, as does a quote touching a raw mark. `header` lines take no marks, only macros.
 */
function esc(s, { header = false } = {}) {
  const t = str(s).replace(/(["'])(?=\1)/g, `$1${ZWSP}`);
  if (header) return t.replace(/%(?=%)/g, `%${ZWSP}`);
  return t.replace(MARKS, (run, at) => `${t[at - 1] === '"' ? ZWSP : ''}""${run}""${t[at + run.length] === '"' ? ZWSP : ''}`);
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A paragraph: each line trimmed, one opening with a line mark shown as written.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (LINE_START.test(l) ? `""${l[0]}""${l.slice(1)}` : l)).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around escaped text; txt2tags wants no space just inside it, so spaces stay outside.
function mark(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? mark('**', esc(oneLine(str(s)))) : '');
// ``mono`` shows its words as written; code holding `` (which would end it) is escaped text instead.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('``') || s.endsWith('`') ? esc(s) : `\`\`${s}\`\``;
}
// An address inside [ ]: what would end it or split it encoded.
const address = (url) => url.replace(/[\s[\]"<>]/g, (c) => encodeURIComponent(c));

/* ── inline ── */

// [words url]; the words lose [ ] (which would end the link early); an address safeUrl refuses is the words alone.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  return `[${oneLine(words.replace(/""\[""/g, '(').replace(/""\]""/g, ')'))} ${address(url)}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', underline: '__', strike: '--', s: '--', strikethrough: '--' };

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
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = mark(w, out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as txt2tags, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return mark(MARK_OF[type], kids());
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
      // Sup, sub and a node no writer knows: every word it holds.
      if (Array.isArray(n.children)) return kids();
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 5) : 2;
}
// = Words = to ===== Words =====, an = opening or ending the words shown as written, then [id] when the id is a txt2tags label.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/^=+|=+$/g, (r) => `""${r}""`);
  if (t === '') return '';
  const m = '='.repeat(levelOf(b));
  const id = str(b.id);
  return `${m} ${t} ${m}${/^[A-Za-z0-9_-]+$/.test(id) ? `[${id}]` : ''}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: : term lines.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).flatMap((it) => [`${pad}: ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => `${pad}  ${oneLine(inline(body(k)))}`.trimEnd())]);

// One line an item, - or +; an item's lists two spaces further in, its other blocks on lines at its words'
// indent; a checklist's box ☐ or ☒. A list at the top is closed by an empty item of its kind.
function list(b, c, ordered, pad = '') {
  const items = asList(b.items);
  if (!items.length) return '';
  const terms = !ordered && b.task !== true && items.every(isTerm);
  const marker = terms ? ':' : ordered ? '+' : '-';
  const out = terms ? definitions(b, pad) : items.map((it) => {
    const inner = `${pad}  `;
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const rows = [`${pad}${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, inner) : oneLine(block(k, { ...c, depth: c.depth + 1 }));
      if (s !== '') rows.push(LIST_TYPES.includes(k.type) ? s : `${inner}${s}`);
    }
    return rows.join('\n');
  });
  return [...out, ...(pad === '' ? [marker] : [])].join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, pad) => (c.depth + 1 >= MAX_DEPTH ? `${pad}${esc(TOO_DEEP)}` : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), pad));

// A quote: each line one tab in.
const tabbed = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => `\t${l}`).join('\n');
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return tabbed([lines(inline(body(b))), cite && `— ${esc(oneLine(cite))}`].filter(Boolean).join('\n'));
}
// The tone's label (and title) in bold and its words as a quote, then the blocks of its body.
const callout = (b, c) => join([tabbed([bold(calloutLabel(b)), lines(inline(body(b)))].filter(Boolean).join('\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
// [src] for an image file txt2tags knows by its ending, else a link to it; the alt text and caption under it.
const IMAGE_FILE = /^[\w.,+%$#@!?~/:=&;-]+\.(?:png|jpe?g|gif|bmp|svg|webp|eps)$/i;
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const under = lines(esc([alt, oneLine(str(caption))].filter(Boolean).join('\n\n')));
  if (url === null || url.startsWith('#')) return under;
  if (IMAGE_FILE.test(url)) return join([`[${url}]`, under]);
  return join([link(url, esc(alt || url)), lines(esc(oneLine(str(caption))))]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark('//', esc(oneLine(str(b.caption))))]);
}
// | cells |, the head row opening with ||; a | spaces around would split a cell, so its spaces go.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (x) => oneLine(inline(cellContent(x ?? ''))).replace(/\s*\|\s*/g, '|');
  const row = (r, open) => `${open} ${Array.from({ length: n }, (_, j) => cell(r[j])).join(' | ')} |`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}
// A ``` area shows its lines as written; a line that would close it goes one space in.
function area(s) {
  const t = str(s).replace(/\n+$/, '').replace(/^\n+/, '');
  return t.trim() === '' ? '' : `\`\`\`\n${t.split('\n').map((l) => (l.trim() === '```' ? ` ${l}` : l)).join('\n')}\n\`\`\``;
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ``mono``.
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
  code: (b) => area(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), area(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  equation: (b) => (b.display === true ? area(str(b.tex).trim()) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '-'.repeat(20),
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

/**
 * The document as txt2tags: the three header lines (title, meta.author, meta.date; one empty line when there
 * is no title), the blocks, then the doc's notes. `body: true` writes the blocks and notes alone.
 */
export function toTxt2tags(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const author = oneLine(asList(meta.author ?? meta.authors).map(str).filter(Boolean).join(', '));
  const date = oneLine(str(meta.date));
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  if (bare) return out === '' ? '' : `${out}\n`;
  const head = named ? [named, author, date].map((l) => esc(l, { header: true })).join('\n') : '';
  return `${head}\n${out === '' ? '' : `\n${out}\n`}`;
}

export const writer = {
  order: 232,
  format: {
    // Not a playground tab yet.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup (.t2t), which the txt2tags tool turns into man pages, LaTeX and HTML', key: 'txt2tags', ending: 't2t', mcp: true, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: its "" raw marks part markup, never words. The body without the header lines, whose
    // title repeats the doc's, as Zim's and Texinfo's rows write their body.
    { order: 212, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 'txt2tags', write: (blocks) => ({ output: toTxt2tags(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a txt2tags reader yet, it is unread and packages/text/txt2tags-writer.test.mjs pins the form.
const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;
// Blocks txt2tags has no form for keep their words as paragraphs.
const PLAIN = (what) => `txt2tags has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: 'the txt2tags writer gives a heading a [label] only from its own id, not a slug of its words, and a #link is written as [words #id]' },
    'block-ids': { noAnchors: 'txt2tags has a [label] for a heading only: no other block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a ``` area, no language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` area') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which txt2tags has none of: a displayed equation's TeX in a ``` area, an inline one's in ``mono``") },
    escape: { unread: PINNED('escapes (each run txt2tags reads as a mark wrapped in "" raw marks)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as numbered lines at the end)') },
    images: { unread: PINNED('images ([src] for a file with an image ending, the alt text under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is one line at its words' indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words url], with no title") },
    lists: { unread: PINNED('lists (- + and : nested by indent and closed by an empty item, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (** // __ -- and ``mono``; txt2tags has no sup or sub)') },
    meta: { unread: PINNED('header (the title, the authors and the date on its first three lines); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words on lines one tab in, the source after a dash)') },
    spans: { unread: 'a txt2tags table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\+ /m,
    },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (the first header line); the registry writes the body alone, and txt2tags has no place for a language') },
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
