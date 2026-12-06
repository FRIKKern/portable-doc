// SPDX-License-Identifier: Apache-2.0
// render --format xwiki: a doc as XWiki 2.1 syntax, for a page in an XWiki space. = to ====== headings with
// matching closers, ** // __ -- ## ^^ ,, marks, [[words>>url]] links, [[words>>slug]] for another doc and
// [[words>>||anchor="id"]] for a heading, [[image:src||alt="alt"]] images, * and 1. lists nested by repeat
// (** 11. *1. 1*), ; term and : definition lines, |= head and | body cells, {{code language="x"}}, > quotes,
// {{info}} {{warning}} {{error}} {{success}} callouts, {{toc/}} and ----. Doc text goes through one escape,
// esc: a ~ before each character XWiki could read as markup, so {{ }} in doc text never opens a macro.
// Code is written as written inside {{code}}, which XWiki never reads as markup. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Each ~ [ ] { } | \ < >, each character of a doubled ** // __ -- ## ^^ ,, run, and the ( or ) of a (% %).
const MARKUP = /[~[\]{}|\\<>]|([*/_#^,-])\1+|\((?=%)|%(?=\))/g;
// A web address in text stays as written, so XWiki links it; it ends where XWiki's would.
const URL_RUN = /(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'[\]{}|\\~]+/gu;
const tilde = (run) => run.replace(/[^]/g, '~$&');
/** Text as XWiki shows it as written: the one escape every word of the doc outside code goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += t.slice(at, m.index).replace(MARKUP, tilde) + m[0];
    at = m.index + m[0].length;
  }
  return out + t.slice(at).replace(MARKUP, tilde);
};
// A line that would open a heading, a list item or a definition shows its first character as written.
const atStart = (l) => l.replace(/^(?:[=*;:]|(?=[*1]*(?:\*|1\.)(?:[ \t]|$))1)/, '~$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A parameter's value between quotes: its \ and " escaped as XWiki reads them.
const param = (s) => `"${oneLine(str(s)).replace(/[\\"]/g, '\\$&')}"`;
// A mark around escaped text, spaces outside; a mark character at its edge is escaped, so it cannot join the mark.
function mark([m], s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  let inner = core.startsWith(m[0]) ? `~${core}` : core;
  // The last character is escaped already when an odd run of ~ comes before it.
  if (inner.endsWith(m[0]) && inner.slice(0, -1).match(/~*$/)[0].length % 2 === 0) inner = `${inner.slice(0, -1)}~${m[0]}`;
  return `${s.slice(0, lead)}${m}${inner}${m}${s.slice(lead + core.length)}`;
}
const BOLD = ['**'];
const bold = (s) => (nonblank(s) ? mark(BOLD, esc(oneLine(str(s)))) : '');
// ##code## when XWiki reads it as written, {{{code}}} when it holds markup, else ##escaped code##.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  if (esc(s) === s && !s.startsWith('#') && !s.endsWith('#')) return `##${s}##`;
  return !s.includes('}}}') && !s.endsWith('}') ? `{{{${s}}}}` : mark(['##'], esc(s));
}

/* ── inline ── */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const encode = (u) => u.replace(/[\s[\]{}|<>"~\\]/g, (ch) => encodeURIComponent(ch));
// A link's reference and its params: another doc (./slug.json) as its page name, #id as an anchor on
// this page, an address encoded, a file beside the doc as attach:.
function target(href) {
  const url = safeUrl(href);
  if (url === null) return null;
  const doc = /^\.\/([\w-]+)\.json(?:#(.*))?$/.exec(url);
  if (doc) return `${doc[1]}${doc[2] ? `||anchor=${param(doc[2])}` : ''}`;
  if (url.startsWith('#')) return url.length > 1 ? `||anchor=${param(url.slice(1))}` : null;
  return SCHEME.test(url) ? encode(url) : `attach:${encode(url.replace(/^\.\//, ''))}`;
}
// [[words>>reference]]: the words are escaped text, so no >> or ]] in them can end the link.
function link(href, words) {
  const at = target(href);
  return at === null || words.trim() === '' ? words : `[[${words.trim()}>>${at}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const [EM, U, S, SUP, SUB] = [['//'], ['__'], ['--'], ['^^'], [',,']];
const MARK_OF = { bold: BOLD, strong: BOLD, italic: EM, em: EM, underline: U, u: U, strike: S, s: S, strikethrough: S, sup: SUP, superscript: SUP, sub: SUB, subscript: SUB };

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

/** Inline content as XWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
    case 'hardBreak': case 'break': return '\\\\';
    case 'wikilink': {
      const words = esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
      return linked || !/^[\w-]+$/.test(str(n.target)) ? words : link(`./${str(n.target)}.json`, words);
    }
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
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
// A heading's words between as many = as its level; an = that would join the closer is escaped.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/(?<!~)=$/, '~=');
  const bar = '='.repeat(levelOf(b));
  return t === '' ? '' : `${bar} ${t} ${bar}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: ; term and : words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).flatMap((it) => [`; ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => `: ${oneLine(inline(body(k)))}`.trimEnd())]);

// One line an item, its marker after its parents' (* for a bulleted one, 1 for a numbered one): * 1. ** *1. 1*;
// a checklist's box ☐ or ☒; an item's other blocks on the lines under it.
function list(b, c, ordered, up = '') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b).join('\n');
  const marker = `${up}${ordered ? '1.' : '*'}`;
  const deeper = `${up}${ordered ? '1' : '*'}`;
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const out = [`${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, deeper) : block(k, { ...c, depth: c.depth + 1 }).replace(/\n[ \t]*\n\s*/g, '\n');
      if (s !== '') out.push(s);
    }
    return out.join('\n');
  }).join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, up) => (c.depth + 1 >= MAX_DEPTH ? esc(TOO_DEEP) : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), up));

// The tone as its box: note and tip as info, a warning or a loss as warning, danger as error, success as success.
const MACRO_OF = { success: 'success', warning: 'warning', loss: 'warning', danger: 'error' };
function callout(b, c) {
  const word = str(b.tone).trim().toLowerCase();
  const name = word === 'note' || word === 'tip' ? 'info' : MACRO_OF[calloutTone(b.tone)] ?? 'info';
  const inner = join([bold(calloutLabel(b)), lines(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `{{${name}}}\n${inner}\n{{/${name}}}`;
}
// Each line after a >, its source after a dash on the last.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const words = join([lines(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n');
  return words.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
}
// [[image:src||alt="alt"]]: an address as is, a file beside the doc by its name; the caption under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const under = lines(esc(oneLine(str(caption))));
  if (url === null || url.startsWith('#')) return join([lines(esc(alt)), under]);
  return join([`[[image:${encode(url.replace(/^\.\//, ''))}${alt ? `||alt=${param(alt)}` : ''}]]`, under]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark(EM, esc(oneLine(str(b.caption))))]);
}
// |= head cells, then | body cells; a cell's | is escaped text.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, bar) => Array.from({ length: n }, (_, j) => `${bar} ${oneLine(inline(cellContent(r[j] ?? '')))}`.trimEnd()).join(' ');
  return [...(head.length ? [row(head, '|=')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}
// {{code language="x"}} … {{/code}}, the source as written; a source holding {{/code}} is escaped text.
function code(b) {
  const text = codeSource(b).replace(/\n+$/, '').replace(/^\n+/, '');
  if (text.trim() === '') return '';
  if (/\{\{\/code\s*\}\}/i.test(text)) return text.split('\n').map((l) => atStart(esc(l))).join('\\\\\n');
  const lang = str(fieldOf(b, 'lang')).trim();
  return `{{code${/^[\w+#.-]+$/.test(lang) ? ` language=${param(lang)}` : ''}}}\n${text}\n{{/code}}`;
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `1. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in code.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);
const toc = (b) => `{{toc${Number.isSafeInteger(b.depth) && b.depth >= 1 && b.depth <= 6 ? ` depth="${b.depth}"` : ''}/}}`;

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
  code,
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code({ type: 'code', value: str(itemOf(t, 'code-tabs.tabs[]', 'value')), lang: str(t.language) })]))),
  equation: (b) => (b.display === true ? code({ type: 'code', value: str(b.tex).trim() }) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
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
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as XWiki 2.1: the title as a level 1 heading (none when the first heading says it), the blocks, then the doc's notes. */
export function toXWiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const title = named && !said ? heading({ type: 'heading', level: 1, content: [{ type: 'text', value: named }] }) : '';
  const out = join([title, ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 233,
  format: {
    // Not a playground tab yet.
    name: 'xwiki', writer: '@portable-doc/text toXWiki', about: 'XWiki 2.1 syntax, the text of a page in an XWiki space', key: 'xwiki', ending: 'xwiki', mcp: true, options: [], flags: [],
    write: (doc) => toXWiki(doc),
  },
  registry: [
    // XWiki 2.1: its ~ escapes part markup, never words.
    { order: 218, name: 'XWiki', package: '@portable-doc/text', export: 'toXWiki', writes: 'xwiki', write: (blocks) => ({ output: toXWiki(blocks) }) },
  ],
};

// Where no writers-keep test has an XWiki reader yet, it is unread and packages/text/xwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no XWiki reader here yet: packages/text/xwiki-writer.test.mjs pins its ${what}`;
// Blocks XWiki has no form for keep their words as paragraphs.
const PLAIN = (what) => `XWiki has no form for ${what} here: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  XWiki: {
    anchors: { noAnchors: 'XWiki makes its own heading anchors from the words (H and the words run together): a heading gets no id of the doc\'s choosing' },
    'block-coverage': {
      excused: [['toc', 'XWiki builds a contents list from the page\'s own headings: {{toc/}} stands where the block does, and its stored entries are left to it']],
    },
    'block-ids': { noAnchors: 'XWiki text written here carries no {{id/}} macro: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{code language="x"}} … {{/code}}, the source as written)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{code}} block') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math: a displayed equation's TeX in a {{code}} block, an inline one's in ##code##") },
    escape: { unread: PINNED('escapes (a ~ before each character XWiki would read as markup)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; XWiki text cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ([[image:src||alt="alt"]], a file beside the doc by its name)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is written on the lines under it') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[words>>reference]], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by repeat, ; term and : words, ☐ and ☒ boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ -- ## ^^ and ,,)') },
    meta: { noPlace: "an XWiki page's history holds who wrote it and when; its syntax has no header for it" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a dash on the last)') },
    spans: { unread: 'an XWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { unread: "XWiki numbers only 1. lines: steps are written as plain text's numbered lines (blocks-layout.js through its fallback), so its reader gets no list" },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a level 1 heading, unless the first heading says it); XWiki text has no place for a language') },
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
