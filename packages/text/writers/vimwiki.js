// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: a doc as a VimWiki page, to browse and edit in Vim. %title and :tag: lines, = to
// ====== headings with their closers, *bold* _italic_ ~~strike~~ `code`, [[url|words]] links ([[slug|words]]
// for another doc, [[#heading|words]] for an anchor), {{src|alt}} images, - and 1. lists nested by indent with
// [ ] and [X] boxes, term:: definition, | tables with |---| under the head, {{{lang code}}}, quotes as lines
// four spaces in, a callout as a quote led by its tone in bold, and ----. Doc text goes through one escape,
// esc: a \ before each character VimWiki reads as markup. Code shows as written. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// \ * _ ~ ` [ ] { } < > | $ ^, the first of a ,, (subscript) and of a :: (a definition).
const MARKUP = /[\\*_~`[\]{}<>|$^]|,(?=,)|:(?=:)/g;
// A web address in text stays as written, so VimWiki links it; it ends where VimWiki's would.
const URL_RUN = /(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'[\]{}|\\`]+/gu;
/** Text as VimWiki shows it as written: the one escape every word of the doc outside code goes through. */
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
// A line that would open a heading, a rule, a list item, a table row or a %setting shows its first character as written.
const atStart = (l) => l.replace(/^[=\-#|%]/, '\\$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A quote: each line four spaces in, which VimWiki reads as a blockquote.
const indented = (s) => s.split('\n').map((l) => (l.trim() === '' ? '' : `    ${l.trim()}`)).join('\n').replace(/^\n+|\n+$/g, '');
// A mark on escaped text, its spaces outside it.
function mark(sign, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${sign}${core}${sign}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? mark('*', esc(oneLine(str(s)))) : '');
// `code` as written; code holding a ` is its escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('`') ? esc(s) : `\`${s}\``;
}

/* ── inline ── */

// What a [[ ]] or {{ }} cannot hold, encoded.
const target = (url) => url.replace(/[\s[\]{}<>|\\"'`]/g, (c) => encodeURIComponent(c));
// [[url|words]]: #id as [[#id]], another doc (./name.json) as [[name]]; an address safeUrl refuses is the words alone.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  const doc = /^(?:\.\/)?([^:?#]+?)\.json(#.*)?$/i.exec(url);
  const to = target(doc ? `${doc[1]}${doc[2] ?? ''}` : url);
  return to === words.trim() ? `[[${to}]]` : `[[${to}|${words.trim()}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Underline, sup and sub are written as their words.
const MARK_OF = { bold: '*', strong: '*', italic: '_', em: '_', strike: '~~', strikethrough: '~~', s: '~~' };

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

/** Inline content as VimWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
function heading(b) {
  const t = oneLine(inline(body(b)));
  const eq = '='.repeat(levelOf(b));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: term:: definition.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '*' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '*')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).map((it) => `${pad}${atStart(oneLine(esc(inlineText(itemContent(it)))))}:: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd());

// One line an item, - or its number; an item's lists one marker's width further in, its other blocks
// on the lines under it at its words' indent; a checklist's box [ ] or [X].
function list(b, c, ordered, pad = '') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, pad).join('\n');
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return items.map((it, i) => {
    const marker = ordered ? `${start + i}.` : '-';
    const inner = pad + ' '.repeat(marker.length + 1);
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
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

// {{{lang, the code as written, }}}; a line that would close it early gets a space before it. No code, no block.
const code = (source, lang = '') => (str(source).trim() === '' ? '' : `{{{${oneLine(str(lang)).replace(/[^\w+#.-]/g, '')}\n${str(source).replace(/\n+$/, '').split('\n').map((l) => (/^\s*\}\}\}/.test(l) ? ` ${l}` : l)).join('\n')}\n}}}`);
const callout = (b, c) => join([indented(join([bold(calloutLabel(b)), lines(inline(body(b)))], '\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
// A quote's words four spaces in, its source after a dash.
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => indented(join([lines(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n'));
// {{src|alt}}; the caption as a paragraph under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  const words = lines(esc(oneLine(str(caption))));
  if (url === null || url.startsWith('#')) return join([alt, words]);
  return join([`{{${target(url)}${alt ? `|${alt}` : ''}}}`, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark('_', esc(oneLine(str(b.caption))))]);
}
// | a | b | rows, |---|---| under the head row.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''))) || ' ').join(' | ')} |`;
  const out = cells.map(row);
  if (head.length) out.unshift(row(head), `|${Array.from({ length: n }, () => '---').join('|')}|`);
  return out.join('\n');
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in `code`.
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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  equation: (b) => (b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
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

// A VimWiki tag holds no space or colon.
const tagName = (t) => nonblank(t).replace(/[\s:]+/g, '-');
/** The document as VimWiki: %title and a :tag: line from the doc's meta, the blocks, then the doc's notes. */
export function toVimwiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const whole = isMap(doc) && !Array.isArray(doc);
  const title = whole ? oneLine(nonblank(doc.title)) : '';
  const tags = whole && isMap(doc.meta) ? asList(doc.meta.tags).map(tagName).filter(Boolean) : [];
  const head = join([title && `%title ${title}`, tags.length ? `:${tags.join(':')}:` : ''], '\n');
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([head, ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 238,
  format: {
    // Not a playground tab yet.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page to browse and edit in Vim', key: 'vimwiki', ending: 'wiki', mcp: true, options: [], flags: [],
    write: (doc) => toVimwiki(doc),
  },
  registry: [
    // VimWiki: its \ escapes part markup, never words.
    { order: 218, name: 'VimWiki', package: '@portable-doc/text', export: 'toVimwiki', writes: 'vimwiki', write: (blocks) => ({ output: toVimwiki(blocks) }) },
  ],
};

// Where no writers-keep test has a VimWiki reader yet, it is unread and packages/text/vimwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no VimWiki reader here yet: packages/text/vimwiki-writer.test.mjs pins its ${what}`;
// Blocks VimWiki has no form for keep their words as paragraphs.
const PLAIN = (what) => `VimWiki has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  VimWiki: {
    anchors: { noAnchors: "VimWiki's anchor for a heading is its words, not an id of the doc's choosing" },
    'block-ids': { noAnchors: 'VimWiki has no anchor for a block: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{lang, the code as written, }}})') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ }}} code') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math: a displayed equation's TeX in {{{ }}}, an inline one's in `code`") },
    escape: { unread: PINNED('escapes (a \\ before each character VimWiki would read as markup)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; VimWiki cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, the caption under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is one line at its words' indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[url|words]], with no title") },
    lists: { unread: PINNED('lists (- and 1. nested by indent, term:: definition, [ ] and [X] boxes)') },
    marks: { unread: PINNED('marks (*bold* _italic_ ~~strike~~ `code`; VimWiki has no underline, and sup and sub are left as words)') },
    meta: { noPlace: 'the registry writes the blocks alone; a VimWiki page has %title and :tag: lines but no place for who wrote it or when' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words four spaces in, the source after a dash)') },
    spans: { unread: 'a VimWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { form: /^\d+\. /m },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (%title from the doc title); the registry writes the blocks alone') },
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
