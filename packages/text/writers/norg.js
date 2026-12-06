// SPDX-License-Identifier: Apache-2.0
// render --format norg: a doc as a Neorg note for Neovim, its row of the render formats (formats.js) and its
// writer in the registry (scripts/lib/writers.mjs). This file is the whole of it; the reader is formats/norg.js.
// An @document.meta block (title, description, authors, categories, created, version), then the blocks: * to
// ****** headings, *bold* /italic/ _underline_ -strike- `code` ^sup^ ,sub, marks, {https://…}[words] links,
// {:path:}[words] for another doc, {# heading}[words] for a section, .image src, - and ~ lists nested by
// repeat with ( ) and (x) tasks, > quotes nested by repeat, $ definitions, @code lang … @end, @math … @end,
// callouts as quotes opening with the tone in bold, ^ footnotes, ___ dividers and @table rows. Each block is
// read as the plain-text writer reads it, as toTana does; one with no Norg form keeps its words as
// paragraphs. Doc text goes through one escape, esc: a backslash before each character Norg reads as markup.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What Norg reads as markup anywhere in a line: the attached modifiers, links' braces and brackets, inline
// link targets, verbatim bars and the backslash; and what opens a block at a line's start (~ @ = # + :, a .tag).
const INLINE = /[\\*/_\-`^,{}[\]<>|!%$&]/g;
const START = /^([ \t]*)([~@=#+:]|\.(?=\p{L}))/gmu;
/** Text as Norg shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(INLINE, '\\$&').replace(START, '$1\\$2');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');
const lines = (parts) => parts.filter(Boolean).join('\n');
const paras = (parts) => parts.filter(Boolean).join('\n\n');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s{}[\]<>"`\\]/g, (ch) => encodeURIComponent(ch));
// A link target's words: one line, nothing that would end it.
const target = (s) => oneLine(str(s).replace(/[{}[\]\\]/g, ' '));
// Another doc beside this one, a relative .json: its path without the .json and any #part.
const DOC = /^(?:\.\/)?([^?#:]*)\.json(?:#.*)?$/i;
// {https://…}[words] for an address, {:path:}[words] for another doc, {# heading}[words] for a section of
// this one; a refused address is its words.
function link(href, label) {
  const words = oneLine(str(label));
  const named = (to) => (words === '' ? to : `${to}[${esc(words)}]`);
  const h = str(href).trim();
  const doc = DOC.exec(h);
  if (doc && target(doc[1])) return named(`{:${target(doc[1])}:}`);
  if (h.length > 1 && h.startsWith('#')) return named(`{# ${target(h.slice(1).replace(/[-_]+/g, ' ')) || words}}`);
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return esc(words);
  return named(`{${urlEsc(url)}}`);
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Norg has no highlight: its words are plain text.
const MARKS = { strong: '*', em: '/', u: '_', s: '-', sup: '^', sub: ',' };
const MARK_OF = {
  bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', u: 'u', strike: 's', s: 's', strikethrough: 's',
  sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub',
};
const PLAIN = new Set(['mark', 'highlight']);
// Inline code on one line in ` `; code holding a backtick is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('`') ? esc(s) : `\`${s}\``;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return out;
}

/** Inline content as Norg, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  if (PLAIN.has(type)) return kids();
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return ' ';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}
const line = (content) => oneLine(inline(content));

/* ── blocks: each gives its text, '' for nothing ── */

const HEADINGS = { heading: 2, h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = b.type === 'heading' ? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level) : HEADINGS[b.type];
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
const heading = (b) => (line(body(b)) ? `${'*'.repeat(levelOf(b))} ${line(body(b))}` : '');

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// $ term, its definitions on the lines below.
const definitions = (b) => paras(asList(b.items).map((it) => lines([`$ ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => line(body(k)))])));

// - or ~ repeated by nesting (six at most), a task item's ( ) or (x) first; an item's other blocks on the lines under it.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b);
  const level = c.level ?? 1;
  const mark = (ordered ? '~' : '-').repeat(Math.min(level, 6));
  return lines(
    items.map((it) => {
      const box = b.task === true ? (isMap(it) && it.checked === true ? '(x) ' : '( ) ') : '';
      const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1, level: isMap(k) && LIST_TYPES.includes(k.type) ? level + 1 : level }));
      return lines([`${mark} ${box}${line(itemContent(it))}`.trimEnd(), ...kids.map((k) => k.replace(/\n[ \t]*(?=\n)/g, '').replace(/\n\n+/g, '\n'))]);
    }),
  );
}

// Each line behind > (a nested quote's > gains one more), with no blank line, so it stays one quote.
const quoted = (parts) => lines(lines(parts).split('\n').filter((l) => l.trim() !== '').map((l) => (/^>+ /.test(l) ? `>${l}` : `> ${l}`)));
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quoted([line(body(b)), cite ? `— ${esc(oneLine(cite))}` : '']);
// The tone's label (and title) in bold, then the content; the body under it.
const callout = (b, c) => quoted([[bold(calloutLabel(b)), line(body(b))].filter(Boolean).join(' '), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// A ranged tag around verbatim text; a line of only @end or |end would close it early, so it gets a backslash.
const ranged = (tag, src) => `@${tag}\n${src.replace(/^([ \t]*)([@|]end[ \t]*)$/gm, '$1\\$2')}\n@end`;
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return ranged(/^[\w+#.-]{1,40}$/.test(l) ? `code ${l}` : 'code', src);
}
const equation = (b) => (str(b.tex).trim() === '' ? '' : ranged('math', str(b.tex).trim()));

// .image src, then the alt text and caption as words. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  return paras([url === null ? '' : `.image ${urlEsc(url)}`, esc(oneLine(str(b.alt))), esc(oneLine(str(caption)))]);
}

// @table, a line a row, cells parted by |; the header row first.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => Array.from({ length: n }, (_, j) => line(cellContent(r[j] ?? ''))).join(' | ').trim();
  return paras([esc(oneLine(caption)), ranged('table', [...(head.length ? [head] : []), ...cells].map(row).join('\n'))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  return paras([isMap(b.child) ? blocks([b.child], c) : '', esc(oneLine(str(b.caption)))]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const noteText = (notes) => (notes.some(Boolean) ? paras(notes.map((t, i) => `^ ${i + 1}\n${t ? esc(t) : '—'}`)) : '');
const footnote = (b, c) => (b === c.notesBlock ? '' : noteText(notesOf(b)));

// Another block: its plain text, a paragraph a line, each equation in it kept as its TeX in ` `.
const fallback = (b) => paras(heldText(b, (t) => t.split('\n').map((l) => esc(l.trim())).join('\n'), mono).split('\n'));

const titled = (title, rest) => paras([bold(title), rest]);
const HANDLERS = {
  ...Object.fromEntries(Object.keys(HEADINGS).map((t) => [t, heading])),
  paragraph: (b) => line(body(b)),
  ingress: (b) => line(body(b)),
  eyebrow: (b) => line(body(b)),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => paras(asList(b.tabs).filter(isMap).map((t) => titled(t.label, code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)))),
  diff: (b) => paras([esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')), code(str(b.diff), 'diff')]),
  terminal: (b, c) => titled(b.title, paras([blocks(asList(fieldOf(b, 'children')), c), esc(oneLine(str(b.footer)))])),
  equation,
  expandable: (b, c) => titled(b.summary, blocks(asList(fieldOf(b, 'blocks')), c)),
  tabs: (b, c) => paras(asList(b.tabs).filter(isMap).map((t) => titled(t.label, blocks(asList(t.blocks), c)))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '___',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return '';
  }
}
const run = (list, c) => paras(asList(list).map((b) => block(b, c)));
const blocks = (list, c) => run(list, { ...c, depth: c.depth + 1, level: 1 });

// The meta block's values: one line each; a list one item a line. A value that opens with @ | or ] is escaped.
function metaBlock(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const v = (x) => oneLine(str(x)).replace(/^[@|\]]/, '\\$&');
  const one = (key, x) => (v(x) ? [`${key}: ${v(x)}`] : []);
  const many = (key, x) => {
    const items = (typeof x === 'string' ? [x] : asList(x)).map(v).filter(Boolean);
    return items.length ? [`${key}: [`, ...items.map((i) => `  ${i}`), ']'] : [];
  };
  return lines(['@document.meta', ...one('title', doc.title), ...one('description', meta.description), ...many('authors', meta.author ?? meta.authors), ...many('categories', meta.tags), ...one('created', meta.date), 'version: 1.1.1', '@end']);
}

/**
 * The document as a Neorg note: the @document.meta block, then the blocks, a blank line apart, and the
 * doc's footnotes as ^ footnotes at the end. `body: true` writes the blocks alone, with no meta block,
 * for a writer that reads only the doc's words.
 */
export function toNorg(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const text = paras([run(all, { depth: 0, level: 1, notesBlock }), notesBlock ? noteText(notesOf(notesBlock)) : '']);
  const out = text ? `${text}\n` : '';
  if (bare) return out;
  return `${metaBlock(isMap(doc) ? doc : {})}\n${out ? `\n${out}` : ''}`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'norg', writer: '@portable-doc/text toNorg', about: 'Neorg, a .norg note for Neovim', key: 'norg', ending: 'norg', mcp: true, options: [], flags: [],
    write: (doc) => toNorg(doc),
  },
  registry: [
    // Norg: its modifiers and tags part markup, never words. The blocks without the @document.meta block,
    // as TiddlyWiki's row writes its body.
    { order: 209, name: 'Neorg', package: '@portable-doc/text', export: 'toNorg', writes: 'norg', write: (blocks) => ({ output: toNorg(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Norg reader yet, it is unread and packages/text/norg-writer.test.mjs pins the form.
const PINNED = (what) => `no Norg reader here yet: packages/text/norg-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how Norg shows what a test checks. A test-side declaration, kept out of the runtime.
export const keeps = {
  Neorg: {
    anchors: { noAnchors: 'Norg has no anchor for a heading: a {# heading} link names it by its words' },
    'block-ids': { noAnchors: 'Norg has no anchor for a block: a link names a heading by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@code lang … @end, a line of only @end behind a backslash)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its @code block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text, a paragraph a line') },
    embeds: { unread: PINNED('links ({https://…}[words] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math: an equation's TeX in @math … @end, an inline one's in ` `") },
    escape: { unread: PINNED('escapes (a backslash before each character Norg reads as markup)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as numbered ^ footnotes at the end)') },
    images: { unread: PINNED('images (.image src, the alt text and caption as words)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is written on the lines under it') },
    'link-words': { unread: PINNED("links: a link's words are shown inside {target}[words], with no title") },
    lists: { unread: PINNED('lists (- and ~ repeated by nesting, ( ) and (x) tasks, $ definitions for bold terms; no numbers)') },
    marks: { unread: PINNED('marks (* / _ - ^ , and `code`; highlight as plain text)') },
    meta: { unread: PINNED('@document.meta block; the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray modifier shows as a character, it never breaks the note; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> repeated by nesting, the source a — line)') },
    spans: { unread: 'a Norg @table has no merged cells: a table with spans is written in the plain-text form, a paragraph a line' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text, a paragraph a line') },
    steps: { form: /^\d+\. /m },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block an @code block under it)') },
    title: { unread: PINNED('@document.meta title; the registry writes the blocks alone, and Norg has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a code block's language; the schema types it as a plain string, so the test cannot tell its kind"],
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
