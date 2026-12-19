// SPDX-License-Identifier: Apache-2.0
// render --format texinfo: a doc as a Texinfo manual, the source of GNU manuals, which makeinfo builds
// to Info, HTML and PDF. Its row of the render formats (formats.js) and its writer in the registry
// (scripts/lib/writers.mjs); the writer is here too. A \input texinfo header (@setfilename from the
// doc's slug, @settitle, a @titlepage), the Top node, then each top-level heading as @node with
// @chapter, @section, @subsection or @subsubsection by its place in the outline (deeper ones, and a
// heading inside another block, as @subsubheading), each node's @menu of its children; @emph @strong
// @code @sup @sub @var marks, @uref links, @image, @itemize and @enumerate, @table @asis for bold
// terms, @multitable, @example code, @quotation for quotes and callouts (the tone as its type),
// @footnote at each [n] marker and @sp 1 for a divider. Doc text goes through one escape, esc: @ { }
// become @@ @{ @}, so no word of the doc is read as a command. Nothing is fetched or read.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';
import { slug } from '../heading-anchors.js';

// Code, a TeX formula or an address as written: @ { } become @@ @{ @}, so none is read as a command.
const escCode = (s) => str(s).replace(/[@{}]/g, '@$&');
// Pairs makeinfo and TeX set as one mark in running text: -- and --- dashes, `` and '' quotes. An
// empty @w{} between the two keeps each character as written (code is set as written, unpaired).
const LIGATURE = /-(?=-)|`(?=`)|'(?=')/g;
const PAIR = /^(?:--|``|'')$/;
/** Text as Texinfo shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => escCode(s).replace(LIGATURE, '$&@w{}');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
// One argument of a command whose arguments a comma parts (@uref, @image): escaped, its commas @comma{}.
const arg = (s) => esc(oneLine(s)).replace(/,/g, '@comma{}');
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed, a blank one (which would end it) dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));

// Inline Texinfo is built as a piece [lead, core, trail]: the white space before and after (as trim reads
// it) and the words between; all white space is [s, '', '']. A mark wraps the core and two pieces join
// without reading either again, so a word deep in nested marks, a long run of white space under many
// marks and a text with many marks are written in linear time: trimming the whole string at each mark
// read it all again, a square in the marks.
// A piece also carries the first and last character of its words, so two pieces that meet with
// nothing between are parted where they make a pair (a- and -b) without reading the joined words:
// slicing the grown words at each join made V8 flatten them each time, a square in the runs.
const piece = (s) => {
  const core = s.trim();
  if (core === '') return [s, '', '', '', ''];
  const lead = s.length - s.trimStart().length;
  return [s.slice(0, lead), core, s.slice(lead + core.length), core[0], core[core.length - 1]];
};
const joined = (a, b) => (a[2] + b[0] === '' && PAIR.test(a[4] + b[3]) ? `${a[1]}@w{}${b[1]}` : a[1] + a[2] + b[0] + b[1]);
const cat = (a, b) => (a[1] === '' ? [a[0] + b[0], b[1], b[2], b[3], b[4]] : b[1] === '' ? [a[0], a[1], a[2] + b[0], a[3], a[4]] : [a[0], joined(a, b), b[2], a[3], b[4]]);
// A mark around the words, the white space around them left outside; none around white space alone.
const wrap = (cmd, r) => (!cmd || r[1] === '' ? r : [r[0], `@${cmd}{${r[1]}}`, r[2], '@', '}']);
const bold = (s) => (nonblank(s) ? `@strong{${esc(oneLine(s))}}` : '');

// The doc's notes, which a [n] after a word writes as @footnote, and the ones written: set for one call.
let notes = [];
let used = new Set();
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out += `@footnote{${esc(notes[n - 1])}}`;
    } else out += esc(parts[i]);
  }
  return out;
}

/* ── inline ── */

// @uref{address, words}; a section of this doc or a refused address is its words alone.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return esc(words);
  const to = escCode(url).replace(/,/g, '%2C');
  return words === '' || words === url ? `@uref{${to}}` : `@uref{${to}, ${arg(words)}}`;
}
const mono = (v) => (oneLine(v) === '' ? (v === '' ? '' : ' ') : `@code{${escCode(oneLine(v))}}`);

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Underline and strike have no Texinfo form: their words stay, unmarked.
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'emph', em: 'emph', underline: '', u: '', strike: '', s: '', strikethrough: '', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub', var: 'var' };

function leaf(n, linked) {
  let value = leafValue(n);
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
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = piece(url !== undefined ? link(url, value) : code ? mono(value) : text(value));
  for (const w of wraps) out = wrap(w, out);
  return out;
}

/** Inline content as Texinfo, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  const [lead, core, trail] = pieces(nodes, depth, linked);
  return lead + core + trail;
}
function pieces(nodes, depth, linked) {
  if (depth >= MAX_VALUE_DEPTH) return piece(esc(TOO_DEEP));
  if (typeof nodes === 'string' || typeof nodes === 'number') return piece(text(str(nodes)));
  if (Array.isArray(nodes)) return unwrap(nodes).reduce((out, n) => cat(out, pieces(n, depth + 1, linked)), piece(''));
  if (!isMap(nodes)) return piece('');
  const n = nodes;
  const kids = () => pieces(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return piece(mono(codeValue(n)));
    case 'link': return linked ? kids() : piece(link(str(n.href), inlineText(asList(n.children))));
    case 'hardBreak': case 'break': return piece('@*\n');
    case 'wikilink': return piece(esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim()));
    case 'blockref': return piece(esc(`^${str(n.anchor)}`));
    case 'tag': return piece(esc(`#${str(n.name)}`));
    case 'chip': return piece(esc([str(n.text), str(n.note)].filter(Boolean).join(' — ')));
    case 'valueref': return piece(esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback)));
    default: {
      const run = unknownRun(n);
      return run ? pieces(run, depth + 1, linked) : piece(esc(objectText(n)));
    }
  }
}

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const under = (list, c) => asList(list).map((k) => block(k, { ...c, depth: c.depth + 1 }));

// @itemize @bullet or @enumerate (from its start), an @item each, the blocks under an item after its words.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return `@table @asis\n${items.map((it) => join([`@item ${esc(oneLine(inlineText(itemContent(it))))}`, ...under(it.children, c)])).join('\n')}\n@end table`;
  }
  const start = Number.isSafeInteger(b.start) && b.start > 1 ? ` ${b.start}` : '';
  const out = items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    return join([`@item ${box}${para(inline(itemContent(it)))}`.trimEnd(), ...under(listChildren(it), c)]);
  });
  return ordered ? `@enumerate${start}\n${out.join('\n')}\n@end enumerate` : `@itemize @bullet\n${out.join('\n')}\n@end itemize`;
}

// @quotation with its type (a callout's tone label and title), the words, then the source as @author.
function quotation(type, parts) {
  const inside = join(parts);
  return inside === '' && type === '' ? '' : `@quotation${type && ` ${type}`}\n${inside}\n@end quotation`;
}
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation('', [para(inline(body(b))), cite ? `@author ${esc(oneLine(cite))}` : '']);
const callout = (b, c) => quotation(esc(oneLine(calloutLabel(b))), [para(inline(body(b))), ...under(isMap(b.slots) ? b.slots.body : [], c)]);

// The source in @example, its language as a comment line over it. Its last newlines are cut in one
// pass from the end: /\n+$/ tried each newline of a run as a start, so a long run took quadratic time.
function code(source, lang = '') {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return join([/^[\w+#.-]{1,40}$/.test(l) ? `@c ${l}` : '', `@example\n${escCode(src)}\n@end example`], '\n');
}
const inlineMath = (tex) => `@math{${escCode(oneLine(tex))}}`;
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : inlineMath(tex);
}

// @image{file,,,alt,.extension}; with a caption, the caption in @emph under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  // The extension is the file's, never a host's (https://example.com has none).
  const cut = /\.([A-Za-z0-9]{1,5})$/.exec(url);
  const ext = cut && !/^[a-z][a-z0-9+.-]*:\/\/[^/]*$/i.test(url) ? cut[1] : '';
  const file = ext ? url.slice(0, -ext.length - 1) : url;
  // The extension with its dot, as makeinfo joins it to the file: @image{rose,,,A rose,.png}.
  const args = [escCode(file).replace(/,/g, '%2C'), '', '', alt && arg(alt), ext && `.${ext}`];
  while (args.at(-1) === '') args.pop();
  return join([`@image{${args.join(',')}}`, cap && `@emph{${esc(cap)}}`]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `@emph{${esc(cap)}}`]);
}

// @multitable with equal columns, the head row as @headitem, the cells parted by @tab.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, cmd) => `${cmd} ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(' @tab ')}`.trimEnd();
  const cap = oneLine(caption);
  const fractions = Array.from({ length: n }, () => String(Math.floor(100 / n) / 100)).join(' ');
  return join([[`@multitable @columnfractions ${fractions}`, ...(head.length ? [row(head, '@headitem')] : []), ...cells.map((r) => row(r, '@item')), '@end multitable'].join('\n'), cap && `@emph{${esc(cap)}}`]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// The notes no [n] marker wrote as a @footnote, each a [n] paragraph where the footnote block stands.
const noteLines = (list, skip) => join(list.map((t, i) => (skip(i + 1) ? '' : `[${i + 1}] ${t ? esc(t) : '—'}`)));

// Another block: its plain text as paragraphs, each equation in it kept as @math.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, (b) => (nonblank(inlineText(body(b))) ? `@subsubheading ${oneLine(inline(body(b)))}` : '')])),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), ...under(fieldOf(b, 'children'), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...under(fieldOf(b, 'blocks'), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...under(t.blocks, c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b), () => false)),
  divider: () => '@sp 1',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/* ── nodes ── */

const SECTIONING = ['chapter', 'section', 'subsection', 'subsubsection'];

/**
 * The document as a Texinfo manual: the header and Top node, a node a top-level heading, each with
 * the @menu of the nodes under it, and @bye. `body: true` writes the sectioning commands and blocks
 * alone, with no header, Top node, @node line or menu (whose names repeat the headings), for a writer
 * that reads only the doc's words, each once.
 */
export function toTexinfo(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock };
    const top = { kids: [], out: [] };
    const path = [top];
    const taken = new Set(['top']);
    const next = new Map();
    // A node's name: the heading's words without the , : . ( ) Info reads in a menu, kept unique.
    const nameOf = (words) => {
      const base = oneLine(words.replace(/[,:.()@{}\x00-\x1f\x7f]/g, ' ')) || 'Section';
      let n = next.get(base.toLowerCase()) ?? 1;
      let name = base;
      while (taken.has(name.toLowerCase())) name = `${base} ${++n}`;
      next.set(base.toLowerCase(), n);
      taken.add(name.toLowerCase());
      return name;
    };
    const heads = all.filter((b) => isMap(b) && HEADINGS.includes(b.type)).map(rankOf);
    const first = heads.length ? heads.reduce((a, b) => Math.min(a, b)) : 1;
    const sections = [top];
    for (const b of all) {
      if (!isMap(b) || !HEADINGS.includes(b.type)) {
        path.at(-1).out.push(b === notesBlock ? null : block(b, c));
        continue;
      }
      // A heading with no words names no node and says nothing: it writes nothing at all.
      if (!nonblank(inlineText(body(b)))) continue;
      // Its place in the outline: one under the node before at most, so no command is skipped.
      const at = Math.min(rankOf(b) - first + 1, path.length);
      if (at > SECTIONING.length) {
        path.at(-1).out.push(block(b, c));
        continue;
      }
      const name = nameOf(inlineText(body(b)));
      const section = { name, cmd: SECTIONING[at - 1], title: oneLine(inline(body(b))) || esc(name), kids: [], out: [] };
      path.length = at;
      path.at(-1).kids.push(section);
      path.push(section);
      sections.push(section);
    }
    const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) : '';
    const shown = esc(title || 'Manual');
    const menu = (s) => (bare || !s.kids.length ? '' : `@menu\n${s.kids.map((k) => `* ${k.name}::`).join('\n')}\n@end menu`);
    // The notes no marker wrote, made once: the doc's footnote block may stand in it many times.
    let unused;
    const noted = () => (unused ??= noteLines(notes, (n) => used.has(n)));
    const nodes = sections.map((s) => {
      const node = bare ? '' : `@node ${s === top ? 'Top' : s.name}\n`;
      const head = s !== top ? `${node}@${s.cmd} ${s.title}` : bare ? '' : `@ifnottex\n${node}@top ${shown}\n@end ifnottex`;
      return join([head, ...s.out.map((x) => (x === null ? noted() : x)), menu(s)]);
    });
    const out = join(nodes);
    if (bare) return out === '' ? '' : `${out}\n`;
    const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
    const authors = asList(Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => oneLine(typeof a === 'string' ? a : '')).filter(Boolean);
    const file = slug(nonblank(doc?.slug) || nonblank(meta.slug) || title) || 'manual';
    const header = [
      '\\input texinfo',
      `@setfilename ${file}.info`,
      `@settitle ${shown}`,
      '',
      '@titlepage',
      `@title ${shown}`,
      ...authors.map((a) => `@author ${esc(a)}`),
      '@end titlepage',
    ].join('\n');
    return `${header}\n\n${out}\n\n@bye\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}

export const writer = {
  order: 236,
  format: {
    // Not a playground tab yet. An image is a file makeinfo reads beside the .texi; nothing is read here.
    name: 'texinfo', writer: '@portable-doc/text toTexinfo', about: 'a Texinfo manual with a node and a menu for each heading, to build with makeinfo into Info, HTML or PDF', key: 'texinfo', ending: 'texi', mcp: true, options: [], flags: [],
    write: (doc) => toTexinfo(doc),
  },
  registry: [
    // Texinfo: its @ commands part words, never join them. The body without the header, Top node,
    // @node lines and menus, whose words are fixed or repeat the headings, as Zim's row writes its body.
    { order: 216, name: 'Texinfo', package: '@portable-doc/text', export: 'toTexinfo', writes: 'texinfo', write: (blocks) => ({ output: toTexinfo(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Texinfo reader yet, it is unread and packages/text/texinfo-writer.test.mjs pins the form.
const PINNED = (what) => `no Texinfo reader here yet: packages/text/texinfo-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Texinfo: {
    anchors: { noAnchors: 'the Texinfo writer writes no @anchor: a node is named by its heading, and a #link is its words alone' },
    'block-ids': { noAnchors: 'the Texinfo writer writes no @anchor for a block, so no @ref can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@example with each @ { } escaped, the language as a @c line over it)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in @strong over its @example') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in @example or as its plain text') },
    embeds: { unread: PINNED('links (@uref{address, words} for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation in @math, a displayed one as its TeX in @example') },
    escape: { unread: PINNED('escapes (@@ @{ @} for each @ { } of doc text, @comma{} in a comma-parted argument)') },
    expandables: { marks: { mark: /^@strong\{(.+)\}$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker after a word as @footnote, a note no marker names as a [n] paragraph)') },
    images: { unread: PINNED('images (@image{file,,,alt,.extension}, the extension with its dot as makeinfo joins it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item follow its words inside the @item') },
    'link-words': { unread: PINNED("links: a link's words are @uref's second argument") },
    lists: { unread: PINNED('lists (@itemize @bullet and @enumerate nested, ☐ and ☒ boxes, @table @asis for bold terms)') },
    marks: { unread: PINNED('marks (@emph @strong @code @sup @sub @var; underline and strike have no form)') },
    meta: { unread: PINNED('header (@setfilename from the slug, @settitle and a @titlepage with the authors); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'it parses only by running makeinfo, which the test machines do not have; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (@quotation, the source as @author)') },
    spans: { unread: 'a Texinfo @multitable written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^@enumerate/m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in @strong, each code block in @example)') },
    title: { unread: PINNED('title (@settitle and @top); the registry writes the body alone, and the writer writes no @documentlanguage') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a code block's @c line; the schema types it as a plain string, so the test cannot tell its kind"],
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
