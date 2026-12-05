// SPDX-License-Identifier: Apache-2.0
// toPod: a PortableDoc document as Perl POD, the documentation CPAN shows for a module. =pod first and
// =cut last; =head1 to =head4 headings (deeper ones as =head4); B<> bold, I<> italic, C<> code and F<>
// for a path in code; L<words|address> links and L<words|/"section"> for a section of this doc; an image
// as its alt and an L<> to its source; =over 4 / =item * / =back lists, =item 1. numbered and =item term
// for a list of bold terms; code, a diagram's source and tables as verbatim paragraphs, four spaces in;
// a quote or a callout as an =over 4 block, the callout's tone in B<>. A divider is dropped. Each field
// is read as the plain-text writer reads it, as toTid does. Doc text goes through one escape, esc: < and
// > become E<lt> and E<gt>, so no formatting code opens, and a line opening with = gets a Z<> so it opens
// no command. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ESCAPES = { '<': 'E<lt>', '>': 'E<gt>' };
/** Text as POD shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(/[<>]/g, (ch) => ESCAPES[ch]).replace(/^([ \t]*)=/gm, '$1Z<>=');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// An ordinary paragraph: no line opens with a space (that would make it verbatim), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// Text as written, four spaces in: POD reads no code in it, so it is not escaped.
const verbatim = (s) => s.split('\n').map((l) => (l.trim() === '' ? '' : `    ${l.trimEnd()}`)).join('\n');
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}<${core}>${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('B', esc(oneLine(s))) : '');
const over = (inner) => (inner === '' ? '' : `=over 4\n\n${inner}\n\n=back`);

/* ── inline ── */

// Code in C<>, or F<> when it is a path to a file; holding a >, in C<< >>, where a > first or after a
// space is escaped, as only a space and >> would end it.
const FILE = /^(?:~|\.{1,2})?\/?(?:[\w.-]+\/)*[\w-]+\.[A-Za-z0-9]{1,8}$/;
function mono(v) {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  const code = FILE.test(s) && s.includes('/') ? 'F' : 'C';
  if (!s.includes('>')) return `${code}<${esc(s)}>`;
  return `${code}<< ${s.replace(/</g, ESCAPES['<']).replace(/(^|\s)>/g, `$1${ESCAPES['>']}`)} >>`;
}

const sectionName = (s) => esc(oneLine(s)).replace(/["|/]/g, (ch) => ({ '"': 'E<quot>', '|': 'E<verbar>', '/': 'E<sol>' })[ch]);
// L<words|address> for a full address, L<words|/"section"> for a section of this doc (by the heading's
// id, else the words after the #), the words and F<path> for a path. Words a link cannot hold (a / or |)
// are written before a bare L<address>; a refused address is its words alone.
function link(href, label, c) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null) return esc(words);
  if (url.startsWith('#')) {
    const name = sectionName(c.sections.get(url.slice(1)) ?? url.slice(1));
    if (name === '') return esc(words);
    return words === '' || /[|/]/.test(words) ? `${esc(words)} (L</"${name}">)`.trim() : `L<${esc(words)}|/"${name}">`;
  }
  const to = url.replace(/[\s<>|"]/g, (ch) => encodeURIComponent(ch));
  if (!/^[a-z][a-z0-9+.-]*:/i.test(to)) return words === '' ? `F<${to}>` : `${esc(words)} (F<${to}>)`;
  if (words === '' || words === url) return `L<${to}>`;
  return /[|/]/.test(words) ? `${esc(words)} (L<${to}>)` : `L<${esc(words)}|${to}>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// POD has bold and italic; underline is written as italic, strike, sup and sub as plain text.
const MARK_OF = { bold: 'B', strong: 'B', italic: 'I', em: 'I', underline: 'I' };

function leaf(n, c, linked) {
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
  let out = url !== undefined ? link(url, text, c) : code ? mono(text) : esc(text);
  for (const w of new Set(wraps)) out = effect(w, out);
  return out;
}

/** Inline content as POD, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), c, depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)), c);
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : esc(objectText(n));
    }
  }
}
const text = (b, c) => para(inline(body(b), c));

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 4) : 2;
}
function heading(b, c) {
  const t = oneLine(inline(body(b), c));
  return t === '' ? '' : `=head${levelOf(b)} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'B' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'B')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// =over 4, an =item for each item (* or its number, ☐ or ☒ before a checklist's words, a bold term as
// the item itself), the item's words and its other blocks under it, nested lists inside, then =back.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const terms = !ordered && b.task !== true && items.every(isTerm);
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const out = items.map((it, i) => {
    if (terms) return join([`=item ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => text(k, c))]);
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = para(inline(itemContent(it), c));
    return join([ordered ? `=item ${start + i}.` : '=item *', words === '' ? box.trim() : `${box}${words}`, blocks(listChildren(it), c)]);
  });
  return over(join(out));
}

// The tone's label (and title) in bold, the content, then the body, all in an =over 4 block.
const callout = (b, c) => `=over 4\n\n${join([bold(calloutLabel(b)), text(b, c), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n\n=back`;

const code = (source) => {
  const src = str(source).replace(/^\n+|\n+$/g, '');
  return src.trim() === '' ? '' : verbatim(src);
};

// POD has no math: a displayed equation is its TeX as a verbatim paragraph, an inline one in C<>.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// The words in an =over 4 block, the source after a dash.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  return over(join([text(b, c), cite ? `— ${esc(oneLine(cite))}` : '']));
}

// The alt and an L<> to the source; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(b.alt));
  const cap = esc(oneLine(caption));
  const to = url === null ? '' : url.replace(/[\s<>|"]/g, (ch) => encodeURIComponent(ch));
  const shown = to === '' ? alt : /^[a-z][a-z0-9+.-]*:/i.test(to) ? `${alt} L<${to}>`.trim() : `${alt} F<${to}>`.trim();
  return join([shown, cap && effect('I', cap)]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, c, str(b.caption));
  const caption = esc(oneLine(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('I', caption)]);
}

// A verbatim paragraph of aligned columns, two spaces apart, a rule of dashes under the head row; the
// caption in italics under it. Cells are plain text: a verbatim paragraph reads no code.
const width = (s) => [...s].length;
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (x) => oneLine(inlineText(cellContent(x)));
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => cell(r[j] ?? '')));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, width(r[j])), 1));
  const line = (r) => r.map((x, j) => x + ' '.repeat(widths[j] - width(x))).join('  ');
  const out = rows.map(line);
  if (head.length) out.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  const cap = esc(oneLine(caption));
  return join([verbatim(out.join('\n')), cap && effect('I', cap)]);
}

const noteList = (notes) => (notes.some(Boolean) ? over(notes.map((t, i) => `=item ${i + 1}.\n\n${t ? esc(t) : '—'}`).join('\n\n')) : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in C<>.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: text,
  ingress: text,
  eyebrow: text,
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  // A diagram's source as written in a verbatim paragraph, so no E<lt> joins its words; its caption in italics.
  diagram: (b) => join([code(str(b.source)), nonblank(b.caption) ? effect('I', esc(oneLine(b.caption))) : '']),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b, c) => table(b, c),
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+|\s+$/g, '');
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as POD: =pod, the blocks, the doc's footnotes as a numbered list, then =cut. */
export function toPod(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  // A section link names its heading: each heading's words, by its id.
  const sections = new Map();
  const c = { depth: 0, notesBlock, sections };
  for (const b of all) if (isMap(b) && typeof b.id === 'string' && b.id !== '' && /^(?:heading|h[1-3])$/.test(str(b.type))) sections.set(b.id, inlineText(body(b)));
  return `${join(['=pod', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '', '=cut'])}\n`;
}
