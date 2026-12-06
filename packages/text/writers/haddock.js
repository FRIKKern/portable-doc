// SPDX-License-Identifier: Apache-2.0
// render --format haddock: a doc as Haddock markup, for a Haskell package's docs on Hackage. = to ======
// headings, /emphasis/ __strong__ @monospace@, <url words> links ("#id" for one inside the doc), <<src alt>>
// images, * (1) and [term]: lists nested by indent, > bird-track code (no language), quotes as indented
// paragraphs, a callout's label in __strong__ over its words, \( \) and \[ \] math, #id# before a block with
// an id, and grid tables. Doc text goes through one escape, esc: a \ before each character Haddock reads as
// markup, and in a line-opening - = (1) 1. or [term]: Code and TeX show as written. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

const MARKUP = /[\\/_@'"`<>#*]/g;
// A web address in text stays as written, so Haddock links it; it ends where Haddock's would.
const URL_RUN = /(?<![\p{L}\p{N}_])(?:https?|ftp):\/\/[^\s<>"'`\\]+/gu;
/** Text as Haddock shows it as written: the one escape every word of the doc goes through. */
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
// A line that would open a list item, a heading or a definition shows its first character as written.
// (\[ and \( open math, so a [term]: shows its colon as written, and (1) its first digit.)
const atStart = (l) => l.replace(/^[-=]/, '\\$&').replace(/^\((\d)(?=\d*\))/, '(\\$1').replace(/^(\d+)\.(?=\s|$)/, '$1\\.').replace(/^(\[[^\]]*\]):/, '$1\\:');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s, pad = '') => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).map((l) => pad + l).join('\n');
const lines = (s, pad = '') => join(s.split(/\n[ \t]*\n\s*/).map((p) => para(p, pad)));
const encode = (u) => u.replace(/[\s<>\\"']/g, (c) => encodeURIComponent(c));
// A mark on escaped text, its spaces kept outside: /emphasis/, __strong__, @monospace@.
function mark(on, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${on}${core}${on}${s.slice(lead + core.length)}`;
}
const strong = (s) => (nonblank(s) ? mark('__', esc(oneLine(str(s)))) : '');
const mono = (v) => mark('@', esc(oneLine(str(v))));
// TeX as written between \( \) or \[ \]; TeX holding the closer is its escaped words in @ @.
const math = (tex, display) => {
  const t = str(tex).trim();
  const [open, shut] = display ? ['\\[', '\\]'] : ['\\(', '\\)'];
  return t === '' ? '' : t.includes(shut) ? mono(t) : `${open}${t}${shut}`;
};

/* ── inline ── */

// <url words>; a #link inside the doc is its words and then "#id"; an address safeUrl refuses is the words alone.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  if (url.startsWith('#')) return `${words} "#${esc(url.slice(1))}"`;
  return `<${encode(url)} ${oneLine(words)}>`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Haddock has emphasis and strong only: underline, strike, sup and sub are written as their words.
const MARK_OF = { bold: '__', strong: '__', italic: '/', em: '/' };

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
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

/** Inline content as Haddock, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: [term]: words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '__' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '__')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).map((it) => `${pad}[${oneLine(esc(inlineText(itemContent(it)))).replace(/]/g, '\\]')}]: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd());

// One line an item, * or (n); an item's lists one marker's width further in, its other blocks on the lines
// under it at its words' indent; a checklist's box ☐ or ☒.
function list(b, c, ordered, pad = '') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, pad).join('\n');
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return items.map((it, i) => {
    const marker = ordered ? `(${start + i})` : '*';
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

// Each line of code after a bird track; a blank line a lone >, so the block holds; no code, no lines.
const birds = (s) => (str(s).trim() === '' ? '' : str(s).replace(/\n+$/, '').replace(/^\n+/, '').split('\n').map((l) => (l.trim() === '' ? '>' : `> ${l}`)).join('\n'));
const callout = (b, c) => join([strong(calloutLabel(b)), lines(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
// A quote's words as paragraphs four spaces in, its source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return join([lines(inline(body(b)), '    '), cite ? `    — ${esc(oneLine(cite))}` : '']);
}
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  const words = lines(esc(oneLine(str(caption))));
  if (url === null || url.startsWith('#')) return join([alt, words]);
  return join([`<<${encode(url)}${alt ? ` ${alt}` : ''}>>`, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark('/', esc(oneLine(str(b.caption))))]);
}
// A grid table: +---+ borders, | between cells padded to the widest, +===+ under the head.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, r[j].length), 1));
  const rule = (ch) => `+${widths.map((w) => ch.repeat(w + 2)).join('+')}+`;
  const out = [rule('-')];
  rows.forEach((r, i) => out.push(`| ${r.map((x, j) => x.padEnd(widths[j])).join(' | ')} |`, rule(i === 0 && head.length ? '=' : '-')));
  return out.join('\n');
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `(${i + 1}) ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX between \( \).
const fallback = (b) => heldText(b, (t) => lines(esc(t)), (tex) => math(tex, false));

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
  code: (b) => birds(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), birds(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  equation: (b) => math(b.tex, b.display === true),
  expandable: (b, c) => join([strong(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([strong(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

// A block's own id as #id# on the line before it, where Haddock can name it.
const anchor = (b) => (typeof b.id === 'string' && /^[\w.:-]+$/.test(b.id) ? `#${b.id}#\n` : '');
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    const out = (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).replace(/\s+$/, '').replace(/^\n+/, '');
    return out === '' ? '' : `${anchor(b)}${out}`;
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as Haddock: the title as a = heading (none when the first heading says it), the blocks, then the doc's notes. */
export function toHaddock(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([named && !said ? `= ${esc(named)}` : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 222,
  format: {
    // Not a playground tab yet.
    name: 'haddock', writer: '@portable-doc/text toHaddock', about: "Haddock markup for a Haskell package's docs on Hackage", key: 'haddock', ending: 'haddock', mcp: true, options: [], flags: [],
    write: (doc) => toHaddock(doc),
  },
  registry: [
    // Haddock: its \ escapes part markup, never words.
    { order: 212, name: 'Haddock', package: '@portable-doc/text', export: 'toHaddock', writes: 'haddock', write: (blocks) => ({ output: toHaddock(blocks) }) },
  ],
};

// Where no writers-keep test has a Haddock reader yet, it is unread and packages/text/haddock-writer.test.mjs pins the form.
const PINNED = (what) => `no Haddock reader in this test yet: packages/text/haddock-writer.test.mjs pins its ${what}`;
// Blocks Haddock has no form for keep their words as paragraphs.
const PLAIN = (what) => `Haddock has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Haddock: {
    anchors: { noAnchors: 'no Haddock anchor reader in this test yet: packages/text/haddock-writer.test.mjs pins #id# before a heading and a #link as its words then "#id"' },
    'block-ids': { noAnchors: 'no Haddock anchor reader in this test yet: packages/text/haddock-writer.test.mjs pins #id# on the line before a block' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (bird-track > lines; Haddock code has no language, so it is dropped)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in __strong__ over its bird-track code') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED('math (an inline equation between \\( \\), a displayed one between \\[ \\])') },
    escape: { unread: PINNED('escapes (a \\ before each character Haddock would read as markup)') },
    expandables: { unread: PINNED('expandables (the summary in __strong__ over its blocks; Haddock cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a (1) list at the end)') },
    images: { unread: PINNED('images (<<src alt>>, the caption under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is one line at its words' indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside <url words>, with no title") },
    lists: { unread: PINNED('lists (* and (1) nested by indent, [term]: words, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (/emphasis/ __strong__ @monospace@; Haddock has no strike, underline, sup or sub)') },
    meta: { noPlace: "Haddock markup has no header: the package's .cabal file holds who wrote it and when" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as paragraphs four spaces in, the source after a dash)') },
    spans: { unread: 'a Haddock grid table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { unread: "steps are written as plain text's numbered lines, each N. escaped as N\\. so Haddock keeps it text; this test reads only a bare N. at a line start" },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a = heading, unless the first heading says it); Haddock has no place for a language') },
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
