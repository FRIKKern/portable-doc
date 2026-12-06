// SPDX-License-Identifier: Apache-2.0
// render --format muse: a doc as Emacs Muse text, the markup Amusewiki publishes books and libraries
// from. #title, #author, #date and #lang directives from the title and meta, a blank line, then * to
// ***** headings; *emphasis*, **strong**, _underline_, =code= and <del> <sup> <sub>; [[url][words]]
// links and [[src][alt]] images; - and 1. lists nested by indent, term :: definition lists; tables as
// || head and | body rows; <src lang="x"> code, or <example> with no language; <quote> quotes and
// callouts, a callout's tone in bold first; [1] footnotes with their texts at the end; ---- dividers.
// Other blocks have no Muse form: their words are paragraphs. Doc text goes through one escape, esc:
// each run of Muse markup in it is held in <verbatim> </verbatim>. This file is the whole of the writer.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// How many notes the doc being written has: a [n] in its text for one of them stays a note marker.
let noteCount = 0;
// Muse markup in text: * _ = (emphasis, code), [ ] (links, notes), < > (tags), { } (Amusewiki's
// secondary notes and code), | (tables), ~ (a no-break space) and :: (a definition). A [n] for a note
// of the doc is its marker, left as written.
const MARKUP = /\[(\d{1,4})\]|(?:[*_=[\]<>{}|~]|:{2,})+/g;
const hold = (s) => `<verbatim>${s}</verbatim>`;
/** Doc text as Muse shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(MARKUP, (m, n) => (n !== undefined && Number(n) >= 1 && Number(n) <= noteCount ? m : hold(m)));
// A line that would open a directive, a comment or a rule shows its first character as written.
const atStart = (l) => l.replace(/^(?:[#;]|-(?=---))/, hold);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped, <br> breaking them.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('<br>\n');
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s, end = m) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${end}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

// A link's target as Muse reads it: brackets, spaces and angle brackets encoded.
const urlEsc = (u) => u.replace(/[\s[\]<>|]/g, (c) => encodeURIComponent(c));
// [[url][words]] for an address; a section of this doc, or an address safeUrl refuses, is its words.
function link(href, label) {
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return label;
  return label.trim() === '' ? `[[${urlEsc(url)}]]` : `[[${urlEsc(url)}][${label.trim()}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**', '**'], em: ['*', '*'], u: ['_', '_'], del: ['<del>', '</del>'], sup: ['<sup>', '</sup>'], sub: ['<sub>', '</sub>'] };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', u: 'u', strike: 'del', s: 'del', strikethrough: 'del', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const wrap = (name, s) => effect(MARKS[name][0], s, MARKS[name][1]);
// Inline code on one line: =code=, or <code> </code> when it holds an = or an angle bracket; code
// holding </code> is escaped text. Code of only spaces is a space, so the words beside it stay apart.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  if (!/[=<>]/.test(s)) return `=${s}=`;
  return /<\/code/i.test(s) ? esc(s) : `<code>${s}</code>`;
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
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = wrap(w, out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as Muse, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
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
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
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

// * to *****: Muse has five levels, so a level 6 heading is a fifth.
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'*'.repeat(Math.min(levelOf(b), 5))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// term :: definition, one line an item, a term's other definitions after a <br>.
const definitions = (b, c) =>
  asList(b.items).map((it) => `${c.indent} ${oneLine(esc(inlineText(itemContent(it))))} :: ${asList(it.children).map((k) => oneLine(inline(body(k)))).filter(Boolean).join('<br> ')}`.trimEnd()).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:[ \t]|\*+ |<(?:quote|src|example)\b|-{4})/;
// One line an item, led by a space as Muse wants, - or 1. and nested by indent; a checklist's box ☐
// or ☒. An item's other blocks continue its line after a <br> when they are one line, else follow the list.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, c);
  const start = ordered && Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const out = [];
  items.forEach((it, i) => {
    const mark = ordered ? `${start + i}.` : '-';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${c.indent} ${mark} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, indent: nested ? `${c.indent}${' '.repeat(mark.length + 1)}` : '' });
      if (s === '') continue;
      if (nested && /^[ \t]+(?:-|\d+\.|\S.* ::)/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += `<br> ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').trimEnd();
}

// Muse has no callout: a <quote> led by its tone's label (and title) in bold, its content, then every block of its body.
const callout = (b, c) => `<quote>\n${join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n</quote>`;

// A </src> or </example> in the source would end it early: a zero-width space parts its < and /.
const ZWSP = String.fromCharCode(0x200b);
// <src lang="x"> for code with a one-word language, else <example>; the source as written.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '').replace(/<(?=\/(?:src|example)\b)/gi, `<${ZWSP}`);
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return /^[\w#+.-]+$/.test(l) ? `<src lang="${l}">\n${src}\n</src>` : `<example>\n${src}\n</example>`;
}

// Muse has no math: a displayed equation is its TeX as an <example>, an inline one as code.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// <quote> round the words, the source after a dash on its last line.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return `<quote>\n${[t, cite && `— ${esc(oneLine(cite))}`].filter(Boolean).join('<br>\n')}\n</quote>`;
}

// [[src][alt]]; with a caption, the caption in emphasis under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`[[${urlEsc(url)}]${alt && `[${esc(alt)}]`}]`, cap && effect('*', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('*', caption)]);
}

// " head || head" then " cell | cell", one row a line; an empty cell holds a space.
const cell = (x) => oneLine(inline(cellContent(x))) || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, sep) => ` ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(` ${sep} `)}`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes at its end as [n] text, which Muse matches to the [n] markers; an empty note keeps its place with a dash.
const noteDefs = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `[${i + 1}] ${t ? esc(t) : '—'}`).join('\n\n') : '');
// Another footnote block's notes are a numbered list in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : notesOf(b).some(Boolean) ? notesOf(b).map((t, i) => ` ${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in code.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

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
  code: (b) => code(codeSource(b), b.lang),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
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
  const type = str(b.type);
  try {
    // Only blank lines are taken off the start: a list's or a table's leading space is its markup.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

// A meta value as one line: a string, or a list of strings or of { name }.
const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));
const directive = (key, value) => (value === '' ? '' : `#${key} ${value}`);

/**
 * The document as Emacs Muse: its #title, #author, #date and #lang directives and a blank line, then
 * the blocks, then the doc's footnotes as [n] definitions. Blocks alone (an array) have no directives.
 */
export function toMuse(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const was = noteCount;
  noteCount = notesBlock ? notesOf(notesBlock).length : 0;
  try {
    const head = isMap(doc) && !Array.isArray(doc)
      ? join([directive('title', esc(oneLine(nonblank(doc.title)))), directive('author', esc(metaText(meta.author))), directive('date', esc(metaText(meta.date))), directive('lang', metaText(meta.lang).replace(/[^\w-]/g, ''))], '\n')
      : '';
    const c = { depth: 0, indent: '', notesBlock };
    const out = join([head, ...all.map((b) => block(b, c)), notesBlock ? noteDefs(notesOf(notesBlock)) : '']);
    return out === '' ? '' : `${out}\n`;
  } finally {
    noteCount = was;
  }
}

export const writer = {
  order: 228,
  format: {
    // Not a playground tab yet.
    name: 'muse', writer: '@portable-doc/text toMuse', about: 'Emacs Muse text, for publishing books and libraries with Amusewiki', key: 'muse', ending: 'muse', mcp: true, options: [], flags: [],
    write: (doc) => toMuse(doc),
  },
  registry: [
    // Emacs Muse: its <verbatim> escapes part markup, never words. Blocks alone, so no directives.
    { order: 208, name: 'Muse', package: '@portable-doc/text', export: 'toMuse', writes: 'muse', write: (blocks) => ({ output: toMuse(blocks) }) },
  ],
};

// Where no writers-keep test has a Muse reader yet, it is unread and packages/text/muse-writer.test.mjs pins the form.
const PINNED = (what) => `no Muse reader here yet: packages/text/muse-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer, by test: the losses it declares
// (unread, excused, ...) and how the format shows what a test checks. A test-side declaration, kept
// out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Muse: {
    anchors: { noAnchors: 'this writer sets no #anchor before a heading: a link to a section of the doc is its words alone' },
    'block-ids': { noAnchors: 'this writer sets no #anchor before a block: no block carries an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (<src lang="x"> for a one-word language, else <example>, the source as written)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its <src> block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a <src> block or as its plain text') },
    embeds: { unread: PINNED('links ([[https://…][words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which Muse has none of: a displayed equation's TeX in an <example>, an inline one's as code") },
    escape: { unread: PINNED('escapes (each run of Muse markup held in <verbatim> </verbatim>)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker as typed, the notes as [n] definitions at the end)') },
    images: { unread: PINNED('images ([[src][alt]], the caption in emphasis under it)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[url][words]], with no title") },
    lists: { unread: PINNED('lists (- and 1. led by a space and nested by indent, ☐ and ☒ boxes, term :: definitions)') },
    marks: { unread: PINNED('marks (* ** _ =code= and <del> <sup> <sub>)') },
    meta: { unread: PINNED('directives (#title, #author, #date and #lang); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (<quote> round the words, the source after a dash on its last line)') },
    spans: { unread: 'a Muse table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ +\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in <src> or <example>)') },
    title: { unread: PINNED('#title and #lang directives; the registry writes the blocks alone') },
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
