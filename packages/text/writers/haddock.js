// SPDX-License-Identifier: Apache-2.0
// render --format haddock: a doc as Haddock markup, the text of a Haskell package's docs on Hackage. Its
// row of the render formats and its writer in the registry; the writer is here too. = to ====== headings;
// /emphasis/, __strong__ and @monospace@; <url words> links (outside any /emphasis/: the first / of the address
// would end it) and "#id" for an anchor; <<src alt>> images;
// * and (1) lists nested by indent, [term]: definition for bold terms; > bird-track code (the language
// dropped); quotes as paragraphs four spaces in; callouts as their tone label in __strong__ over the text;
// \( \) and \[ \] maths; #id# before a block with an id; grid tables in +---+ borders; dividers dropped.
// Doc text goes through one escape, esc.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Each character Haddock reads as markup anywhere, and a list, heading, table or code mark where a line starts.
// A [ is written \[ (no link, no [term]: definition opens there) and a ] as written: \[ ... \] is display
// maths, so a \] after it would turn the words between into an equation.
const MARKUP = /[\\/_@'"<>#*[|&]/g;
const LINE_MARK = /^([ \t]*)(?:([-=+])|\((\d)(\d*\))|(\d+)\.(?=\s|$))/gm;
const starts = (s) => s.replace(LINE_MARK, (_, pad, mark, d, rest, n) => (mark ? `${pad}\\${mark}` : d ? `${pad}(\\${d}${rest}` : `${pad}${n}\\.`));
/**
 * Text as Haddock shows it as written: the one escape every word of the doc goes through. A \ before each
 * character Haddock reads as markup; 'line' for whole lines also escapes a mark that opens a line, 'piece'
 * for part of one (the line it ends up in escapes its start).
 */
function esc(s, where = 'line') {
  const out = str(s).replace(MARKUP, '\\$&');
  return where === 'line' ? starts(out) : out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed, a blank one dropped, a line start escaped.
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, n) => s.replace(/^(?=.)/gm, ' '.repeat(n));
function wrap(mark, s) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
// Whether `s` holds a / no \ stands before, as a link's address does: inside /emphasis/ it would end it there.
const hasSlash = (s) => s.replace(/\\[^]/g, '').includes('/');
const strong = (s) => (nonblank(s) ? `__${esc(oneLine(s), 'piece')}__` : '');
// An address inside < > or << >>: a space or what would end it percent-encoded.
const addr = (u) => u.replace(/[\s<>\\]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
const ID = /^[\w.:-]+$/;

/* ── inline ── */

// <url words>; an anchor is "#id" after its words. Words that hold < or > go before the link, escaped.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null) return esc(words, 'piece');
  if (url.startsWith('#')) {
    const id = url.slice(1);
    if (!ID.test(id)) return esc(words, 'piece');
    return words === '' || words === id || words === url ? `"#${id}"` : `${esc(words, 'piece')} "#${id}"`;
  }
  if (words === '' || words === url) return `<${addr(url)}>`;
  return /[<>]/.test(words) ? `${esc(words, 'piece')} <${addr(url)}>` : `<${addr(url)} ${esc(words, 'piece')}>`;
}
const mono = (v) => {
  const s = oneLine(v);
  return s === '' ? '' : `@${esc(s, 'piece')}@`;
};
// \( \) inline, its TeX as written; TeX that would close it early is @monospace@.
const inlineMath = (tex) => (/\\\)/.test(tex) ? mono(tex) : `\\(${oneLine(tex)}\\)`);

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Underline, strike, sup and sub have no Haddock mark: their words stay, unmarked.
const WORD = /[\p{L}\p{N}]/u;
const MARK_OF = { bold: '__', strong: '__', italic: '/', em: '/', var: '/', underline: '', u: '', strike: '', s: '', strikethrough: '', sup: '', superscript: '', sub: '', subscript: '' };

function leaf(n, linked, open, near) {
  let value = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) { if (!open.includes(MARK_OF[name])) wraps.push(MARK_OF[name]); }
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : isCode ? mono(value) : esc(value, 'piece');
  for (const w of [...new Set(wraps)]) out = w !== '/' ? wrap(w, out) : hasSlash(out) ? out : italic(out, near.before, near.after(), near);
  return out;
}

// A run in /emphasis/. In a text with a link (`links`), a run that touches a letter or a digit outside it is its
// words alone: read back, a / opens nothing after one and closes nothing before one, and a / left over would pair
// with the one in an address.
const italic = (run, left, right, { links }) => (links && ((WORD.test(left) && /^\S/.test(run)) || (WORD.test(right) && /\S$/.test(run))) ? run : wrap('/', run));
// Pieces in /emphasis/: as one run, or, where a link is among them, each run beside it, the link as it is.
function emphasis(pieces, near) {
  let out = '';
  let run = '';
  for (const piece of pieces) {
    if (hasSlash(piece)) {
      out += italic(run, out.slice(-1) || near.before, piece[0], near) + piece;
      run = '';
    } else run += piece;
  }
  return out + italic(run, out.slice(-1) || near.before, near.after(), near);
}
// What stands beside a run: the character before it, what finds the one after it, and whether the text holds a link.
const ALONE = { before: '', after: () => '', links: false };

/**
 * Inline content as Haddock, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. open holds
 * the marks already open around it: a mark open again inside itself is written once, since Haddock reads
 * __a __b__ c__ as the words a, then a strong b c. near is what stands beside it (ALONE).
 */
function inline(nodes, depth = 0, linked = false, open = [], near = ALONE) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP, 'piece');
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes), 'piece');
  if (Array.isArray(nodes)) {
    const list = unwrap(nodes);
    let out = '';
    list.forEach((n, i) => {
      const after = () => {
        for (let j = i + 1; j < list.length; j++) {
          const first = inlineText([list[j]])[0];
          if (first) return first;
        }
        return near.after();
      };
      out += inline(n, depth + 1, linked, open, { ...near, before: out.slice(-1) || near.before, after });
    });
    // An unescaped < is a link's: the whole text is written again, with its emphasis clear of the addresses.
    if (depth === 0 && !near.links && out.replace(/\\[^]/g, '').includes('<')) return inline(nodes, 0, linked, open, { ...near, links: true });
    return out;
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inner = open, beside = near) => inline(asList(n.children), depth + 1, linked, inner, beside);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) {
    const mark = MARK_OF[type];
    if (mark === '' || open.includes(mark)) return kids();
    if (mark === '/' && depth + 1 < MAX_VALUE_DEPTH) return emphasis(unwrap(asList(n.children)).map((k) => inline(k, depth + 2, linked, [...open, mark])), near);
    return wrap(mark, kids([...open, mark], { ...ALONE, links: near.links }));
  }
  switch (type) {
    case 'text': return leaf(n, linked, open, near);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), 'piece');
    case 'blockref': return esc(`^${str(n.anchor)}`, 'piece');
    case 'tag': return esc(`#${str(n.name)}`, 'piece');
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '), 'piece');
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), 'piece');
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, open, near) : esc(objectText(n), 'piece');
    }
  }
}

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
// = to ======, by level; inside a list or another block, its words in __strong__.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  return c.depth > 0 ? wrap('__', words) : `${'='.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '__' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '__')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// * or (1) items; the blocks under an item four spaces in; bold terms as [term]: definition.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && items.every(isTerm)) {
    return items.map((it) => `[${esc(oneLine(inlineText(itemContent(it))), 'piece')}]: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd()).join('\n');
  }
  const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
  return items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const mark = ordered ? `(${start + i})` : '*';
    const words = indent(para(inline(itemContent(it))), 4).trimStart();
    const under = asList(listChildren(it)).map((k) => indent(block(k, { ...c, depth: c.depth + 1 }), 4)).filter(Boolean);
    return [`${mark} ${box}${words}`.trimEnd(), ...under].join('\n');
  }).join('\n');
}

// Paragraphs four spaces in: a quote's source last; a callout's tone label in __strong__ first.
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => indent(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']), 4);
const callout = (b, c) => join([strong(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// > bird tracks, each source line as written; Haddock has no place for the language. The last
// newlines are cut in one pass from the end: /\n+$/ tried each newline of a run as a start, so a
// long run took quadratic time.
function codeBlock(source) {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  return src.trim() === '' ? '' : src.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
}
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? (/\\\]/.test(tex) ? codeBlock(tex) : `\\[${tex}\\]`) : inlineMath(tex);
}

// <<src alt>>, the alt as written when it holds nothing that would end it, else after it, escaped.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const img = alt === '' ? `<<${addr(url)}>>` : /[<>\\]/.test(alt) ? `<<${addr(url)}>>\n${esc(alt)}` : `<<${addr(url)} ${alt}>>`;
  return join([img, cap && `/${esc(cap, 'piece')}/`]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `/${esc(cap, 'piece')}/`]);
}

// A grid table: +---+ borders round each row, +===+ under the head row; a caption in /emphasis/ under it.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((m, r) => Math.max(m, [...r[j]].length), 1));
  const rule = (ch) => `+${widths.map((w) => ch.repeat(w + 2)).join('+')}+`;
  const row = (r) => `|${r.map((s, j) => ` ${s}${' '.repeat(widths[j] - [...s].length)} `).join('|')}|`;
  const out = [rule('-')];
  rows.forEach((r, i) => out.push(row(r), rule(i === 0 && head.length ? '=' : '-')));
  const cap = oneLine(caption);
  return join([out.join('\n'), cap && `/${esc(cap, 'piece')}/`]);
}

// Another block: its plain text as paragraphs, each equation in it as \( \).
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, heading])),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => codeBlock(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), codeBlock(str(b.diff))]),
  terminal: (b, c) => join([strong(b.title), ...asList(fieldOf(b, 'children')).map((k) => block(k, { ...c, depth: c.depth + 1 })), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([strong(b.summary), ...asList(fieldOf(b, 'blocks')).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b) => asList(b.notes).map((note, i) => `[${i + 1}] ${isMap(note) && nonblank(note.text) ? esc(oneLine(note.text), 'piece') : '—'}`).join('\n\n'),
  divider: () => '',
  // An action as a <url words> link; a card's and columns' blocks each written as it is alone, so a link in them stays one.
  action: (b) => para(link(str(b.href), str(b.label))),
  card: (b, c) => {
    const slot = (name) => (isMap(b.slots) ? asList(b.slots[name]) : []);
    const media = slot('media').map((el) => (isMap(el) && !('type' in el) ? { ...el, type: 'image' } : el));
    return join([...media, ...slot('title'), ...slot('body'), ...slot('action')].map((k) => block(k, { ...c, depth: c.depth + 1 })));
  },
  columns: (b, c) => join(asList(b.columns).flatMap((col) => asList(col)).map((k) => block(k, { ...c, depth: c.depth + 1 }))),
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    const out = (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+/, '').trimEnd();
    const id = str(b.id);
    return out !== '' && ID.test(id) && c.depth === 0 ? `#${id}#\n${out}` : out;
  } catch {
    return '';
  }
}

/** The document as Haddock markup: its blocks, a blank line between each. */
export function toHaddock(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0 })));
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 241,
  format: {
    // Not a playground tab yet. An image is an address Haddock reads; nothing is read here.
    name: 'haddock', writer: '@portable-doc/text toHaddock', about: 'Haddock markup for a Haskell package page on Hackage, with = headings, @code@, <links> and > code', key: 'haddock', ending: 'haddock', mcp: false, options: [], flags: [],
    write: (doc) => toHaddock(doc),
  },
  registry: [
    // Haddock: its \ escapes part markup, never words.
    { order: 221, name: 'Haddock', package: '@portable-doc/text', export: 'toHaddock', writes: 'haddock', write: (blocks) => ({ output: toHaddock(blocks) }) },
  ],
};

// Where no writers-keep test has a Haddock reader yet, it is unread and packages/text/haddock-writer.test.mjs pins the form.
const PINNED = (what) => `no Haddock reader in the writers-keep tests yet: packages/text/haddock-writer.test.mjs pins its ${what}`;
// What Haddock has no form for: its words kept as paragraphs.
const DROPPED = (what) => `Haddock has no form for ${what}, dropped as markup: its words are kept as paragraphs`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Haddock: {
    anchors: { noAnchors: 'the Haddock writer writes #id# only for a heading with its own id, not the slug anchors.js gives one with none' },
    'block-ids': { noAnchors: 'no writers-keep reader reads Haddock\'s #id# yet: packages/text/haddock-writer.test.mjs pins it before a block with an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (> bird-track lines, the source as written, the language dropped: Haddock has no place for it)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in __strong__ over its > lines') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in > lines or as its plain text') },
    embeds: { unread: PINNED('links (<url words> for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as \\( \\), a displayed one as \\[ \\]') },
    escape: { unread: PINNED('escapes (a \\ before each character Haddock reads as markup and a mark that opens a line)') },
    expandables: { marks: { mark: /^[ \t]*__(.+)__$/m } },
    footnotes: { unread: DROPPED('footnotes: each [n] marker stays as text, every note as [n] and its text') },
    images: { unread: PINNED('images (<<src alt>>, a caption in /emphasis/ under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are four spaces in') },
    'link-words': { unread: PINNED("links: a link's words follow the address in <url words>") },
    lists: { unread: PINNED('lists (* and (1) nested by indent, [term]: definition for bold terms; boxes as ☐ and ☒ text)') },
    marks: { unread: PINNED('marks (/emphasis/ __strong__ @monospace@; strike, underline, sup and sub have no form)') },
    meta: { noPlace: "a Haddock page's module header holds who wrote it and when; the writer writes the body alone" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (paragraphs four spaces in, the source on a — line last)') },
    spans: { unread: 'a Haddock grid table is written with no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: DROPPED('stats, charts and the other blocks it has no markup for') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\(\d+\) /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in __strong__, each code block in > lines)') },
    title: { unread: "a Haddock page's title is its module's name, which the doc does not give: the writer writes the body alone" },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['lang', 'a setting Haddock has no place for: code is > lines with no language; the schema types it as a plain string, so the test cannot tell its kind'],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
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
