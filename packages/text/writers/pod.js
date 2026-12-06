// SPDX-License-Identifier: Apache-2.0
// toPod: a PortableDoc document as Perl's POD, for a module's documentation on CPAN. =pod, then
// =encoding UTF-8 when the text needs it, the doc's title under =head1 NAME, then the blocks: =head1
// to =head4 headings (deeper ones =head4), B<> I<> C<> and F<> codes (C<< >> when the code holds a >),
// L<words|address> links and L<words|/"section"> for a section of this doc, an image as its alt and
// an L<> to its address, =over 4 lists with =item *, =item 1. or =item term (each nested level its own
// =over), steps as an =item 1. list, code as verbatim paragraphs four spaces in (a code's language as
// =for highlighter over them), a diagram as "Diagram (mermaid):" over its source verbatim and its
// caption, quotes and callouts as =over 4 blocks (a callout's tone in B<>), a table
// as verbatim aligned text, and =cut. A divider has no form and is left out. Each field is read as
// the plain-text writer reads it, as toTid does. Doc text goes through one escape, esc: < and > as
// E<lt> and E<gt>, and a line opening with = after Z<>, so no text opens a code or a command.
// render --format pod's row and its registry writer are at the end. This file is the whole of it.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, maxOf, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

/** Doc text as POD shows it as written: the one escape every word of the doc goes through. `gt: false` keeps > for a C<< >> code. */
const esc = (s, { gt = true } = {}) =>
  str(s)
    .replace(gt ? /[<>]/g : /</g, (ch) => (ch === '<' ? 'E<lt>' : 'E<gt>'))
    .replace(/^([ \t]*)=/gm, '$1Z<>=');
// In an L<>, a | or / would end the words: they are escaped too.
const escLink = (s) => esc(s).replace(/[|/]/g, (ch) => (ch === '|' ? 'E<verbar>' : 'E<sol>'));
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as ordinary paragraphs: no line may open with a space, which would make it verbatim.
const para = (s) => join(s.split(/\n[ \t]*\n\s*/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join('\n')));
// Plain text, a line a paragraph, so a formatter's reflow joins none of them.
const lines = (s) => join(s.split('\n').map((l) => l.trim()));
function effect(code, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${code}<${core}>${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('B', esc(oneLine(str(s)))) : '');
const verbatim = (s) => s.split('\n').map((l) => (l.trim() === '' ? '' : `    ${l}`)).join('\n');

/* ── inline ── */

// A file name or a path, which F<> marks, else code in C<>.
const FILE = /^(?:~?\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)+\/?$|^[\w-]+\.(?:pm|pl|pod|t|json|md|txt|ya?ml|toml|js|mjs|sh|conf|cfg|ini|xml|html|csv)$/i;
// C<code>, or C<< code >> when the code holds a >: as many brackets as end no run of > in it.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  const code = FILE.test(s) ? 'F' : 'C';
  if (!s.includes('>')) return `${code}<${esc(s)}>`;
  const n = Math.max(2, maxOf((s.match(/>+/g) ?? []).map((r) => r.length + 1), 0));
  return `${code}${'<'.repeat(n)} ${esc(s, { gt: false })} ${'>'.repeat(n)}`;
}

const urlEsc = (u) => u.replace(/[\s|<>"]/g, (ch) => encodeURIComponent(ch));
// L<words|address> for an address with a scheme, L<words|/"section"> for a section of this doc (named by
// its heading's words when the doc has that heading), the words and the address in F<> for a relative one,
// and the words alone for a refused address.
function link(href, label, c) {
  const words = oneLine(str(label));
  const url = safeUrl(href);
  if (url === null || url === '') return esc(words);
  if (url.startsWith('#')) {
    const id = url.slice(1);
    const section = escLink(oneLine(c.sections.get(id) ?? decodeSafe(id))).replace(/"/g, 'E<quot>');
    if (section === '') return esc(words);
    return words === '' ? `L</"${section}">` : `L<${escLink(words)}|/"${section}">`;
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return join([esc(words), `(${mono(url)})`], ' ');
  return words === '' || words === url ? `L<${urlEsc(url)}>` : `L<${escLink(words)}|${urlEsc(url)}>`;
}
function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// POD has bold and italic; underline, strike, superscript and subscript are left as their words.
const MARK_OF = { bold: 'B', strong: 'B', italic: 'I', em: 'I' };
const PLAIN_MARKS = new Set(['underline', 'u', 'strike', 's', 'strikethrough', 'sup', 'superscript', 'sub', 'subscript']);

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
  if (PLAIN_MARKS.has(type)) return kids();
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

/* ── blocks ── */

const H_TYPES = { h1: 1, h2: 2, h3: 3 };
function headOf(b) {
  const n = H_TYPES[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 4) : 2;
}
function heading(b, c) {
  const t = oneLine(inline(body(b), c));
  return t === '' ? '' : `=head${headOf(b)} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'B' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'B')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// =over 4, an =item a list item (* a bullet, 1. a number, a definition list's term as itself; a
// checklist's box ☐ or ☒ before its words), the item's words and its blocks under it, then =back.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const terms = !ordered && b.task !== true && items.every(isTerm);
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const out = items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = oneLine(inline(itemContent(it), c));
    // A term opening with * or a digit would read as a bullet or a number: Z<> goes first.
    if (terms) return join([`=item ${oneLine(esc(inlineText(itemContent(it)))).replace(/^(?=[*\d])/, 'Z<>')}`, ...asList(it.children).map((k) => para(inline(body(k), c)))]);
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1 }));
    return join([ordered ? `=item ${start + i}.` : '=item *', para(`${box}${words}`), ...kids]);
  });
  return join(['=over 4', ...out, '=back']);
}

// =over 4, the tone's label (and title) in B<>, the content, the body, then =back.
function callout(b, c) {
  return join(['=over 4', bold(calloutLabel(b)), para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c), '=back']);
}

// The source as written, each line four spaces in: POD reads a verbatim paragraph as is, so it needs no
// escape. A language goes before it as =for highlighter, which MetaCPAN reads to colour the code.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return join([/^[\w+#.-]{1,40}$/.test(l) ? `=for highlighter language=${l}` : '', verbatim(src)]);
}

// "Diagram (mermaid):", then the Mermaid source byte for byte as one verbatim paragraph, every line four
// spaces in (a blank one too, so the paragraph does not end), never escaped, so a < or ``` in it stays as
// written; then its caption as a paragraph, through the escape.
function diagram(b) {
  const src = str(b.source).replace(/\n+$/, '');
  const cap = para(esc(oneLine(str(b.caption))));
  if (src.trim() === '') return cap;
  return join(['Diagram (mermaid):', src.split('\n').map((l) => `    ${l}`).join('\n'), cap]);
}

// Steps as a numbered list: =over 4, each step with a title or blocks as =item 1., =item 2. and on, its
// title in B<>, its blocks under it, then =back.
function steps(b, c) {
  const kept = asList(b.steps)
    .filter(isMap)
    .map((s) => ({ title: str(s.title), blocks: asList(itemOf(s, 'steps.steps[]', 'blocks')) }))
    .filter((s) => s.title !== '' || s.blocks.length);
  if (!kept.length) return '';
  return join(['=over 4', ...kept.map((s, i) => join([`=item ${i + 1}.`, bold(s.title), blocks(s.blocks, c)])), '=back']);
}

// POD has no math: a displayed equation is its TeX as verbatim code, an inline one in C<>.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// =over 4, the words, the source after a dash, =back.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  if (t === '' && !cite) return '';
  return join(['=over 4', t, cite ? `— ${esc(oneLine(cite))}` : '', '=back']);
}

// The alt and an L<> to the address; with a caption, the caption in I<> under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  const cap = esc(oneLine(str(caption)));
  const to = url === null ? '' : /^[a-z][a-z0-9+.-]*:/i.test(url) ? `L<${urlEsc(url)}>` : mono(url);
  return join([join([alt, to && (alt ? `(${to})` : to)], ' '), cap && effect('I', cap)]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, c, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('I', caption)]);
}

// A cell as verbatim text shows it: its words as written, a link's address after them in < >.
function cellText(nodes, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return TOO_DEEP;
  if (Array.isArray(nodes)) return nodes.map((n) => cellText(n, depth + 1)).join('');
  if (!isMap(nodes)) return typeof nodes === 'string' ? nodes : '';
  const words = nodes.type === 'text' ? leafValue(nodes) : inlineText([nodes]);
  const href = nodes.type === 'link' ? str(nodes.href) : markAttr(asList(nodes.marks).find((m) => markName(m) === 'link'), 'href');
  const url = href === '' ? null : safeUrl(href);
  return url ? `${words} <${url}>` : words;
}
// A table as verbatim text: each column as wide as its widest cell, a rule of - under the head row;
// the caption in I<> under it.
const width = (s) => [...s].length;
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(cellText(cellContent(r[j] ?? '')))));
  if (n === 0 || rows.every((r) => r.every((x) => x === ''))) return '';
  const widths = Array.from({ length: n }, (_, j) => maxOf(rows.map((r) => width(r[j])), 1));
  const line = (r) => r.map((x, j) => x + ' '.repeat(widths[j] - width(x))).join('  ').trimEnd();
  const text = rows.map(line);
  if (head.length) text.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  const cap = esc(oneLine(caption));
  return join([verbatim(text.join('\n')), cap && effect('I', cap)]);
}

const noteList = (notes) => (notes.some(Boolean) ? join(['=over 4', ...notes.map((t, i) => join([`=item ${i + 1}.`, t ? esc(t) : '—'])), '=back']) : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text, a line a paragraph, each equation in it kept as its TeX in C<>.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  steps,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diagram,
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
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
    // Blank lines and line ends go, never a verbatim paragraph's leading spaces.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/**
 * The document as POD: =pod, =encoding UTF-8 when the text holds more than ASCII, =head1 NAME and the
 * doc's title, the blocks and the doc's footnotes as a numbered list, then =cut. `body: true` writes
 * the blocks alone, for a writer that reads only the doc's words.
 */
export function toPod(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  // Each top-level heading's id and words, so a #link names the section as POD does: by its heading.
  const sections = new Map();
  for (const b of all) {
    if (isMap(b) && (b.type === 'heading' || Object.hasOwn(H_TYPES, b.type)) && typeof b.id === 'string' && b.id !== '') sections.set(b.id, inlineText(body(b)));
  }
  const c = { depth: 0, notesBlock, sections };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  if (bare) return out === '' ? '' : `${out}\n`;
  const title = isMap(doc) && !Array.isArray(doc) ? esc(oneLine(str(doc.title))) : '';
  const text = join([title && `=head1 NAME\n\n${title}`, out]);
  return `${join(['=pod', /[^\x00-\x7f]/.test(text) ? '=encoding UTF-8' : '', text, '=cut'])}\n`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'pod', writer: '@portable-doc/text toPod', about: "Perl's POD, =pod to =cut, for a module's documentation on CPAN", key: 'pod', ending: 'pod', mcp: true, options: [], flags: [],
    write: (doc) => toPod(doc),
  },
  registry: [
    // POD: its codes (B<> E<lt> L<>) part markup from words. The blocks without =pod, =cut and the
    // NAME heading, which are no words of the doc's, as Zim's row writes its body.
    { order: 209, name: 'POD', package: '@portable-doc/text', export: 'toPod', writes: 'pod', write: (blocks) => ({ output: toPod(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a POD reader yet, it is unread and packages/text/pod-writer.test.mjs pins the form.
const PINNED = (what) => `no POD reader in the writers-keep tests yet: packages/text/pod-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  POD: {
    anchors: { noAnchors: 'POD has no anchor for a heading: an L<> names a section by its words' },
    'block-ids': { noAnchors: 'POD has no anchor for a block: an L<> names a section by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (verbatim paragraphs four spaces in, the language over them as =for highlighter language=…)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in B<> over its verbatim paragraph') },
    diagrams: { unread: PINNED('diagrams (Diagram (mermaid): over the source byte for byte as a verbatim paragraph, the caption a paragraph under it)') },
    embeds: { unread: PINNED('links (L<words|https://…> for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which POD has none of: a displayed equation's TeX as verbatim code, an inline one's in C<>") },
    escape: { unread: PINNED('escapes (E<lt> and E<gt> for < and >, Z<> before a line opening with =)') },
    expandables: { unread: PINNED('expandables (the summary in B<> over its blocks, its < and > as E<lt> and E<gt>)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as an =item 1. list at the end)') },
    images: { unread: PINNED('images (the alt, then an L<> to the address)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows its words before the next =item') },
    'link-words': { unread: PINNED("links: a link's words are shown inside L<words|address>, with no title") },
    lists: { unread: PINNED('lists (=over 4 to =back, =item * and =item 1., =item term for bold terms, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (B<> I<> C<> and F<>; underline, strike, superscript and subscript are their words)') },
    meta: { unread: PINNED('header (=pod, =encoding UTF-8 and =head1 NAME with the title); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray code letter shows as written, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (=over 4 to =back, the source after a dash)') },
    spans: { unread: 'a POD table is verbatim aligned text with no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: { form: /^=item \d+\.$/m },
    terminal: { unread: PINNED('terminal blocks (the title in B<>, each code block as verbatim text)') },
    title: { unread: PINNED('title (=head1 NAME and the title under it); the registry writes the blocks alone, and POD has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as =for highlighter's language; the schema types it as a plain string, so the test cannot tell its kind"],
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
