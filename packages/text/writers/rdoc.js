// SPDX-License-Identifier: Apache-2.0
// render --format rdoc: a doc as Ruby RDoc markup, for a gem's README.rdoc. = to ====== headings, *bold*
// _italic_ +code+ on one word and <b> <em> <tt> on more, {words}[url] links (link: for a relative one), an
// image as its address on a line of its own, * and 1. lists nested by indent, [term] words for a list of
// bold terms, code, quotes, tables and a callout's words as verbatim text indented two spaces, and ---.
// Doc text outside verbatim goes through one escape, esc: a \ before each character RDoc reads as markup.
// Verbatim shows as written and every line of it is indented, so none leaves it. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';
import { toPlainText } from '../index.js';

// \ * _ + { } [ ] < >, each colon of a ::, and link: at a word's start (RDoc would link it).
const MARKUP = /[\\*_+{}[\]<>]|:(?=:)|(?<=:):|(?<![\p{L}\p{N}_])(?=link:)/gu;
// A web address in text stays as written, so RDoc links it; it ends where RDoc's would.
const URL_RUN = /(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'[\]{}|\\]+/gu;
/** Text as RDoc shows it as written: the one escape every word of the doc outside verbatim goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += t.slice(at, m.index).replace(MARKUP, '\\$&') + m[0];
    at = m.index + m[0].length;
  }
  return out + t.slice(at).replace(MARKUP, '\\$&');
};
// A line that would open a heading, a rule, a list item or a directive shows its first character as written.
const atStart = (l) => l.replace(/^(?:[=:-]|(?:\d+|[A-Za-z])\.(?=[ \t]|$))/, '\\$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Inline content as the plain-text writer reads it: the words verbatim text shows as written.
const plain = (content) => (typeof content === 'string' ? content : toPlainText([{ type: 'paragraph', content }])).trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// Its last newlines cut in one pass from the end: /\n+$/ tried each newline of a run as a start, a square.
const cutEndNewlines = (s) => {
  let end = s.length;
  while (end > 0 && s[end - 1] === '\n') end--;
  return s.slice(0, end);
};
// Verbatim: each line as written, two spaces in; a blank line stays blank.
const verbatim = (s) => cutEndNewlines(str(s)).split('\n').map((l) => (l.trim() === '' ? '' : `  ${l}`)).join('\n').replace(/^\n+/, '');
// A mark on escaped text: *word* (or _word_) on one plain word, <b> (or <em>) on more; spaces stay outside.
function mark([one, tag], s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const on = /^[\p{L}\p{N}]+$/u.test(core) ? `${one}${core}${one}` : `<${tag}>${core}</${tag}>`;
  return `${s.slice(0, lead)}${on}${s.slice(lead + core.length)}`;
}
const BOLD = ['*', 'b'];
const bold = (s) => (nonblank(s) ? mark(BOLD, esc(oneLine(str(s)))) : '');
// +code+ on one word RDoc takes as written, else <tt> around the escaped code.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return /^[\p{L}\p{N}_.:/-]+$/u.test(s) ? `+${s}+` : `<tt>${esc(s)}</tt>`;
}

/* ── inline ── */

// {words}[url]: an address with a scheme as is, any other after link:; what a [ ] cannot hold encoded.
// An address safeUrl refuses is the words alone; words holding a } (which would end them) put the address after.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  const at = `${/^[a-z][a-z0-9+.-]*:/i.test(url) ? '' : 'link:'}${url.replace(/[\s[\]{}<>|\\"']/g, (c) => encodeURIComponent(c))}`;
  return words.includes('}') ? `${words} (${at})` : `{${words.trim()}}[${at}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// RDoc has bold and italic only: underline, strike, sup and sub are written as their words.
const MARK_OF = { bold: BOLD, strong: BOLD, italic: ['_', 'em'], em: ['_', 'em'] };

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

// *word* _word_ +word+ open and close only with no letter or digit right before or after them, as RDoc reads
// them: one beside a letter or digit of the run before or after is written as its tag, <b> <em> <tt>, so a then
// bold b is a<b>b</b>, not a*b*, which reads back as the words a*b*. Spaces a run keeps outside count as its edge.
const WORD_RUN_FORM = /^(\s*)(?:\*([\p{L}\p{N}]+)\*|_([\p{L}\p{N}]+)_|\+([\p{L}\p{N}_.:/-]+)\+)(\s*)$/u;
const WORDY = /[\p{L}\p{N}]/u;
// A part's first and last character as whole code points, so a letter past U+FFFF (𐐀) is read as a letter.
const firstChar = (s) => (s === '' ? '' : String.fromCodePoint(s.codePointAt(0)));
function lastChar(s) {
  const n = s.length;
  if (n === 0) return '';
  const low = s.charCodeAt(n - 1);
  const high = n > 1 ? s.charCodeAt(n - 2) : 0;
  return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? s.slice(n - 2) : s[n - 1];
}
function apart(parts) {
  for (let i = 0; i < parts.length; i++) {
    const m = WORD_RUN_FORM.exec(parts[i]);
    if (m === null) continue;
    let before = '';
    for (let j = i - 1; j >= 0 && before === ''; j--) before = lastChar(parts[j]);
    let after = '';
    for (let j = i + 1; j < parts.length && after === ''; j++) after = firstChar(parts[j]);
    if (!(m[1] === '' && WORDY.test(before)) && !(m[5] === '' && WORDY.test(after))) continue;
    const on = m[2] !== undefined ? `<b>${m[2]}</b>` : m[3] !== undefined ? `<em>${m[3]}</em>` : `<tt>${esc(m[4])}</tt>`;
    parts[i] = `${m[1]}${on}${m[5]}`;
  }
  return parts.join('');
}

/** Inline content as RDoc, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return apart(unwrap(nodes).map((n) => inline(n, depth + 1, linked)));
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
      // Underline, strike, sup, sub and a node no writer knows: every word it holds.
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
function heading(b) {
  const t = atStart(oneLine(inline(body(b))));
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: [term] words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).map((it) => `${pad}[${oneLine(esc(inlineText(itemContent(it))))}] ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd());

// One line an item, * or its number; an item's lists one marker's width further in, its other blocks
// on the lines under it at its words' indent; a checklist's box ☐ or ☒.
function list(b, c, ordered, pad = '') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, pad).join('\n');
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return items.map((it, i) => {
    const marker = ordered ? `${start + i}.` : '*';
    const inner = pad + ' '.repeat(marker.length + 1);
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const out = [`${pad}${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, inner) : oneLine(block(k, { ...c, depth: c.depth + 1 }));
      if (s !== '') out.push(LIST_TYPES.includes(k.type) ? s : `${inner}${s}`);
    }
    return out.join('\n');
  }).join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, pad) => (c.depth + 1 >= MAX_DEPTH ? `${pad}${esc(TOO_DEEP)}` : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), pad));

// The tone's label (and title) in bold, its words as verbatim text under it, then the blocks of its body.
const callout = (b, c) => join([bold(calloutLabel(b)), verbatim(plain(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
// A quote's words as verbatim text, its source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return verbatim([plain(body(b)), cite && `— ${oneLine(cite)}`].filter(Boolean).join('\n'));
}
// The address on its own line, which RDoc shows as the image; its alt text and caption as a paragraph under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = lines(esc([oneLine(str(b.alt)), oneLine(str(caption))].filter(Boolean).join('\n\n')));
  if (url === null || url.startsWith('#')) return words;
  return join([`${/^[a-z][a-z0-9+.-]*:/i.test(url) ? '' : 'link:'}${url.replace(/[\s[\]{}<>|\\"']/g, (ch) => encodeURIComponent(ch))}`, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark(['_', 'em'], esc(oneLine(str(b.caption))))]);
}
// Verbatim columns padded to their widest cell, a | between them and a rule under the head.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(plain(cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, r[j].length), 1));
  const line = (r) => r.map((x, j) => x.padEnd(widths[j])).join(' | ').trimEnd();
  const out = rows.map(line);
  if (head.length) out.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('-+-'));
  return verbatim(out.join('\n'));
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in +code+ or <tt>.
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
  code: (b) => verbatim(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), verbatim(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  equation: (b) => (b.display === true ? verbatim(str(b.tex).trim()) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '---',
};

// A block's own words, its white space at the end cut by trimEnd (the same characters as \s, one pass:
// /\s+$/ tried each space of a run inside the block as a start, a square).
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as RDoc: the title as a bold lead line (none when the first heading says it), the blocks, then the doc's notes. */
export function toRdoc(doc) {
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
  order: 224,
  format: {
    // Not a playground tab yet.
    name: 'rdoc', writer: '@portable-doc/text toRdoc', about: 'RDoc markup for a Ruby gem\'s README.rdoc', key: 'rdoc', ending: 'rdoc', mcp: true, options: [], flags: [],
    write: (doc) => toRdoc(doc),
  },
  registry: [
    // RDoc: its \ escapes part markup, never words.
    { order: 211, name: 'RDoc', package: '@portable-doc/text', export: 'toRdoc', writes: 'rdoc', write: (blocks) => ({ output: toRdoc(blocks) }) },
  ],
};

// Where no writers-keep test has an RDoc reader yet, it is unread and packages/text/rdoc-writer.test.mjs pins the form.
const PINNED = (what) => `no RDoc reader here yet: packages/text/rdoc-writer.test.mjs pins its ${what}`;
// Blocks RDoc has no form for keep their words as paragraphs.
const PLAIN = (what) => `RDoc has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  RDoc: {
    anchors: { noAnchors: 'RDoc markup has no anchor for a heading of its own choosing, and a #link is written as link:#id' },
    'block-ids': { noAnchors: 'RDoc markup has no anchor for a block: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (verbatim text, each line two spaces in, no language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its verbatim code') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which RDoc has none of: a displayed equation's TeX as verbatim text, an inline one's in +code+ or <tt>") },
    escape: { unread: PINNED('escapes (a \\ before each character RDoc would read as markup)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; RDoc cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images (the address on a line of its own, the alt text under it)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is one line at its words\' indent') },
    'link-words': { unread: PINNED("links: a link's words are shown inside {words}[url], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by indent, [term] words, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (*bold* _italic_ +code+ on a word, <b> <em> <tt> on more; RDoc has no strike, underline, sup or sub)') },
    meta: { noPlace: 'a README.rdoc has no header: the gem\'s gemspec holds who wrote it and when' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as verbatim text, the source after a dash)') },
    spans: { unread: 'an RDoc table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\d+\. /m,
    },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it); RDoc has no place for a language') },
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
