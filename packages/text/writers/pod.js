// SPDX-License-Identifier: Apache-2.0
// render --format pod: a doc as Perl's POD (perlpod), for a CPAN module's documentation. =pod at the start
// and =cut at the end, =head1 to =head4 headings (deeper ones =head4), B<> I<> C<> codes (F<> for a file
// name, C<< >> when code holds a >), L<words|url> links and L<words|/"section"> for an anchor, an image as
// its alt text linked to its address, =over 4 / =item * (1., or a term) / =back lists, code and tables as
// verbatim paragraphs four spaces in, quotes and callouts (the tone in B<>) inside =over 4; no divider.
// Doc text outside verbatim goes through one escape, esc: < > as E<lt> E<gt>, a line-opening = as Z<>=.
// Verbatim shows as written and every line of it is indented, so none leaves it. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';
import { toPlainText } from '../index.js';
import { fromPod } from '../pod-import.js';

const ENTITY = { '<': 'E<lt>', '>': 'E<gt>', '|': 'E<verbar>', '/': 'E<sol>', '"': 'E<quot>' };
/** Text as POD shows it as written: the one escape every word of the doc outside verbatim goes through.
 * `also` adds the characters a place reads as markup (| and / in a link's words, " in a section name). */
const esc = (s, also = '') => str(s).replace(new RegExp(`[<>${also}]`, 'g'), (ch) => ENTITY[ch]).replace(/^([ \t]*)=/gm, '$1Z<>=');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Inline content as the plain-text writer reads it: the words verbatim text shows as written.
const plain = (content) => (typeof content === 'string' ? content : toPlainText([{ type: 'paragraph', content }])).trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// Verbatim: each line as written, four spaces in; a blank line stays blank.
const verbatim = (s) => str(s).replace(/\n+$/, '').split('\n').map((l) => (l.trim() === '' ? '' : `    ${l}`)).join('\n').replace(/^\n+/, '');
// A code on escaped text, its spaces outside it.
function mark(code, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${code}<${core}>${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? mark('B', esc(oneLine(str(s)))) : '');
// A file name or path: F<>.
const FILE = /^(?:[\w.~-]*\/)+[\w.-]*$|^[\w-]+\.[A-Za-z]{1,4}$/;
// C<code>, or F<> for a file; C<< code >> when it holds a >, a > after a space escaped so only the last closes it.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  if (FILE.test(s)) return `F<${s}>`;
  if (!s.includes('>')) return `C<${esc(s)}>`;
  return `C<< ${s.replace(/</g, ENTITY['<']).replace(/(?<=\s)>/g, ENTITY['>'])} >>`;
}

/* ── inline ── */

// L<words|url> for an address with a scheme, L<words|/"section"> for an anchor (the heading's words
// when the doc has it), else the words and the address as F<>; an address safeUrl refuses is the words alone.
function link(href, words, c) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  const text = words.trim().replace(/[|/]/g, (ch) => ENTITY[ch]);
  if (url.startsWith('#')) return `L<${text}|/"${esc(c.sections.get(url.slice(1)) ?? url.slice(1), '"')}">`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return `${words} (F<${esc(url)}>)`;
  return `L<${text}|${url.replace(/[\s<>|"']/g, (ch) => encodeURIComponent(ch))}>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// POD has bold and italic (and S<> for words that do not break): underline, strike, sup and sub are their words.
const MARK_OF = { bold: 'B', strong: 'B', italic: 'I', em: 'I' };

function leaf(n, c, linked) {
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
  return url === undefined ? out : link(url, out, c);
}

/** Inline content as POD, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return mark(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), kids(true), c);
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
      return run ? inline(run, c, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 4) : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
function heading(b, c) {
  const t = oneLine(inline(body(b), c));
  return t === '' ? '' : `=head${levelOf(b)} ${t}`;
}

const over = (inner) => (inner === '' ? '' : `=over 4\n\n${inner}\n\n=back`);
// A list whose every item is a bold term over paragraphs, as importers write a definition list: =item term.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'B' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'B')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// =item *, =item 1. or =item term, the item's words as the paragraph under it, its blocks after them
// (a list inside as its own =over); a checklist's box ☐ or ☒.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  const terms = !ordered && b.task !== true && items.every(isTerm);
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  const inner = { ...c, depth: c.depth + 1 };
  return over(join(items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = oneLine(inline(itemContent(it), c));
    if (terms) return join([`=item ${oneLine(esc(inlineText(itemContent(it)))).replace(/^(?=[*\d])/, 'Z<>')}`, ...asList(it.children).map((k) => block(k, inner))]);
    return join([`=item ${ordered ? `${start + i}.` : '*'}`, `${box}${words}`.trim(), ...listChildren(it).map((k) => (c.depth + 1 >= MAX_DEPTH ? esc(TOO_DEEP) : block(k, inner)))]);
  })));
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';

// The tone's label (and title) in bold, its words, then the blocks of its body, all inside =over 4.
const callout = (b, c) => over(join([bold(calloutLabel(b)), lines(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]));
// A quote's words inside =over 4, its source after a dash.
const quote = (b, c, cite = nonblank(fieldOf(b, 'cite'))) => over(join([lines(inline(body(b), c)), cite && `— ${esc(oneLine(cite))}`]));
// The alt text (else the address) linked to the image's address, its caption as a paragraph under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  const words = lines(esc(oneLine(str(caption))));
  if (url === null || url.startsWith('#')) return join([alt, words]);
  const at = url.replace(/[\s<>|"']/g, (ch) => encodeURIComponent(ch));
  const shown = !/^[a-z][a-z0-9+.-]*:/i.test(url) ? join([alt, `F<${esc(url)}>`], ' ') : alt ? `L<${alt.replace(/[|/]/g, (ch) => ENTITY[ch])}|${at}>` : `L<${at}>`;
  return join([shown, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark('I', esc(oneLine(str(b.caption))))]);
}
// Verbatim columns padded to their widest cell, a | between them and a rule under the head.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(plain(cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, r[j].length), 1));
  const out = rows.map((r) => r.map((x, j) => x.padEnd(widths[j])).join(' | ').trimEnd());
  if (head.length) out.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('-+-'));
  return verbatim(out.join('\n'));
}
const noteList = (notes) => (notes.some(Boolean) ? over(notes.map((t, i) => `=item ${i + 1}.\n\n${t ? esc(t) : '—'}`).join('\n\n')) : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in C<>.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);
const paragraph = (b, c) => lines(inline(body(b), c));

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph,
  ingress: paragraph,
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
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
  divider: () => '',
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

// Each heading's words by its id, for L<words|/"section">.
function sectionsOf(all) {
  const out = new Map();
  for (const b of all) if (isHeading(b) && nonblank(b.id) && !out.has(b.id)) out.set(b.id, oneLine(inlineText(body(b))));
  return out;
}

/** The document as POD between =pod and =cut: the title under =head1 NAME (none when the first heading says it), the blocks, then the doc's notes. */
export function toPod(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock, sections: sectionsOf(all) };
  const out = join([named && !said ? `=head1 NAME\n\n${esc(named)}` : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `=pod\n\n${out}\n\n=cut\n`;
}

/** The blocks POD output reads back as; none when the reader cannot read it. */
function readBack(output) {
  try {
    return fromPod(output).doc.blocks;
  } catch {
    return [];
  }
}

export const writer = {
  order: 223,
  format: {
    // Not a playground tab yet.
    name: 'pod', writer: '@portable-doc/text toPod', about: "Perl's POD, for a CPAN module's documentation", key: 'pod', ending: 'pod', mcp: true, options: [], flags: [],
    write: (doc) => toPod(doc),
  },
  registry: [
    // POD: its E<lt> E<gt> escapes run into the words beside them, so its words are also read back by the POD reader.
    {
      order: 213, name: 'POD', package: '@portable-doc/text', export: 'toPod', writes: 'pod',
      write: (blocks) => {
        const output = toPod(blocks);
        return { output, readBack: readBack(output) };
      },
    },
  ],
};

// Where no writers-keep test has a POD reader yet, it is unread and packages/text/pod-writer.test.mjs pins the form.
const PINNED = (what) => `no POD reader here yet: packages/text/pod-writer.test.mjs pins its ${what}`;
// Blocks POD has no form for keep their words as paragraphs.
const PLAIN = (what) => `POD has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  POD: {
    anchors: { noAnchors: 'POD has no anchor of its own choosing: a section is named by its heading, and a #link by that heading\'s words' },
    'block-ids': { noAnchors: 'POD has no anchor for a block: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (verbatim paragraphs, each line four spaces in, no language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in B<> over its verbatim code') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which POD has none of: a displayed equation's TeX as verbatim text, an inline one's in C<>") },
    escape: { unread: PINNED('escapes (< > as E<lt> E<gt>, a line-opening = as Z<>=)') },
    expandables: { unread: PINNED('expandables (the summary in B<> over its blocks; POD cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered =over list at the end)') },
    images: { unread: PINNED('images (the alt text as L<> to the address)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is its own paragraph after the item\'s words') },
    'link-words': { unread: PINNED("links: a link's words are shown inside L<words|url>, with no title") },
    lists: { unread: PINNED('lists (=over 4, =item * or 1. or a term, =back, nested; ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (B<> I<> C<> F<>; POD has no strike, underline, sup or sub)') },
    meta: { noPlace: 'a POD page has no header of its own: a module\'s AUTHOR section is prose the doc writes itself' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray code shows as its letters, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words inside =over 4, the source after a dash)') },
    spans: { unread: 'a POD table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\d+\. /m,
    },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (under =head1 NAME, unless the first heading says it); POD has no place for a language') },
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
