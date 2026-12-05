// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: its row of the render formats (formats.js), its writer in the registry
// (scripts/lib/writers.mjs) and the writer itself. This file is the whole of it.
//
// toTxt2tags writes a doc as txt2tags markup, which the txt2tags tool turns into man pages, LaTeX and
// HTML: the three header lines (title, meta.author, meta.date; one empty line with no title), then = to
// ===== headings with [anchor] for a heading's id, **bold** //italic// __underline__ --strike-- and
// ``mono``, [words url] links, [src] images, - + and : lists nested by indent and closed by an empty
// item, || head and | body table rows, ``` code areas, tab-indented quotes, a callout as a quote with
// its tone in bold, and 20 dashes for a divider. A block with no form keeps its words as paragraphs.
// Doc text goes through one escape, esc: each risky run is wrapped in "" raw marks, so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What txt2tags reads as markup: a doubled mark (** // __ -- `` '' %% for a macro), a bracket (links and
// images), a | (table cells), and a line's opening = - + : % | (title, list, comment, table). A run of
// "" would open raw text itself: each " of it is raw text of its own.
const MARKUP = /^[ \t]*[=+:%|-]|\*{2,}|\/{2,}|_{2,}|-{2,}|`{2,}|'{2,}|%{2,}|"{2,}|[[\]|]/gm;
/** Text as txt2tags shows it as written: the one escape every word of the doc goes through. */
const esc = (s) =>
  str(s).replace(MARKUP, (m) => {
    const lead = /^[ \t]*/.exec(m)[0];
    const run = m.slice(lead.length);
    return lead + (run.startsWith('"') ? run.replace(/"/g, '"""""') : `""${run}""`);
  });
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line trimmed (a leading tab would make a quote), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around the words, outside their own spaces: txt2tags reads none with a space inside it.
function effect(mark, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s[\]"|]/g, (ch) => encodeURIComponent(ch));
// A link's words hold no bracket, so the link ends where it should.
const linkWords = (s) => esc(oneLine(str(s).replace(/[[\]]/g, ' ')));
// [words url]; a refused address is its words alone.
function link(href, label) {
  const url = safeUrl(href);
  const words = linkWords(label);
  if (url === null || url === '') return esc(oneLine(str(label)));
  return words === '' ? `[${urlEsc(url)}]` : `[${words} ${urlEsc(url)}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', underline: '__', u: '__', strike: '--', s: '--', strikethrough: '--' };
// Inline code on one line in `` ``; code holding `` is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('``') ? esc(s) : `\`\`${s}\`\``;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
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
  for (const w of wraps) out = effect(w, out);
  return out;
}

/** Inline content as txt2tags, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? Math.min(n, 5) : 2;
}
// = words = to ===== words =====, a = in the words escaped as raw text, and [anchor] for the heading's id.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/(""[^"\s]*"")|=+/g, (m, raw) => raw ?? `""${m}""`);
  if (t === '') return '';
  const marks = '='.repeat(levelOf(b));
  const anchor = str(b.id).replace(/[^A-Za-z0-9_-]/g, '');
  return `${marks} ${t} ${marks}${anchor && `[${anchor}]`}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
// One line an item, - + or : and two more spaces for each level; a checklist's box ☐ or ☒; an empty
// item closes the list. An item's other blocks continue its line when they are one line, else follow the list.
function list(b, c) {
  const items = asList(b.items);
  const terms = !isOrdered(b) && b.task !== true && items.length > 0 && items.every(isTerm);
  const mark = terms ? ':' : isOrdered(b) ? '+' : '-';
  const pad = c.indent;
  const out = [];
  for (const it of items) {
    if (terms) {
      out.push(`${pad}: ${oneLine(esc(inlineText(itemContent(it))))}`, `${pad}  ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`);
      continue;
    }
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${pad}${mark} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, indent: nested ? `${pad}  ` : '' });
      if (s === '') continue;
      if (nested && /^ *[-+:] /.test(s)) {
        if (line !== '') out.push(line);
        out.push(s);
        line = '';
      } else if (!/\n|^\s*(?:[-+:|\t=%]|```)/.test(s)) line = line === '' ? `${pad}  ${s}` : `${line} ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  if (!out.length) return '';
  out.push(`${pad}${mark}`);
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

// A quote: each line opened by a tab.
const tabbed = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => `\t${l}`).join('\n');
// A callout is a quote with its tone's label (and title) in bold first, then the blocks of its body.
const callout = (b, c) => join([tabbed(join([bold(calloutLabel(b)), para(inline(body(b)))], '\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// The source as written between ``` lines; a line of the source that would close it gets a space first.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : `\`\`\`\n${src.replace(/^(?=`{3,}[ \t]*$)/gm, ' ')}\n\`\`\``;
}
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return t === '' && !cite ? '' : tabbed(join([t, cite ? `— ${esc(oneLine(cite))}` : ''], '\n'));
}

// [src], its alt and caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = esc(oneLine([str(b.alt), str(caption)].filter((s) => s.trim()).join(' — ')));
  return join([url === null ? '' : `[${urlEsc(url)}]`, url === null ? words : effect('//', words)], '\n');
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', effect('//', esc(oneLine(str(b.caption))))]);
}

// || head | head |, then | cell | cell |, one row a line.
const cell = (x) => oneLine(inline(cellContent(x))) || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, open) => `${open} ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ')} |`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')).filter(Boolean);
// txt2tags has no notes: each footnote block's notes as a numbered list where it stands.
const footnote = (b) => (notesOf(b).length ? [...notesOf(b).map((t) => `+ ${esc(t)}`), '+'].join('\n') : '');
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in `` ``.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list({ ...b, type: t }, c)])),
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '-'.repeat(20),
};

// A block's txt2tags, its leading spaces kept (a nested list's lines open with them).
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
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

// The three header lines: title, author and date, each on one line through the escape.
const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
function header(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const title = field(doc.title);
  if (title === '') return '\n';
  const authors = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => field(isMap(a) ? a.name : a)).filter(Boolean);
  return `${[title, authors.join(', '), field(meta.date)].map(esc).join('\n')}\n\n`;
}

/** The document as txt2tags: the header lines, then the blocks. `body: true` leaves the header out. */
export function toTxt2tags(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0, indent: '' })));
  const text = out === '' ? '' : `${out}\n`;
  return bare || Array.isArray(doc) || !isMap(doc) ? text : header(doc) + text;
}

export const writer = {
  order: 333,
  format: {
    // Not a playground tab yet.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup, which the txt2tags tool turns into man pages, LaTeX and HTML', key: 'txt2tags', ending: 't2t', mcp: true, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: its "" raw marks part markup, never words. The body alone: the header is no words of it.
    { order: 273, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 'txt2tags', write: (blocks) => ({ output: toTxt2tags(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a txt2tags reader yet, it is unread and packages/text/txt2tags-writer.test.mjs pins the form.
const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares and how the
// format shows what a test checks. Test-side: render, MCP and the playground read only `writer`.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: "this writer gives a heading [anchor] only for its own id, not anchors.js's slug, and a #link is its words alone" },
    'block-ids': { noAnchors: 'txt2tags has anchors only on titles: a block id is not written' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` areas, a closing line in the source one space in)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` area') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a ``` area or as its plain text') },
    embeds: { unread: PINNED('links ([words url] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which txt2tags has none of: a displayed equation's TeX in a ``` area, an inline one's in `` ``") },
    escape: { unread: PINNED('escapes (each risky run of characters in "" raw marks)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a + list where the block stands)') },
    images: { unread: PINNED('images ([src], the alt and caption in italics under it)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words url], with no title") },
    lists: { unread: PINNED('lists (- + and : nested by indent, ☐ and ☒ boxes, an empty item closing each)') },
    marks: { unread: PINNED('marks (** // __ -- and ``mono``; txt2tags has no sup or sub)') },
    meta: { unread: PINNED('header lines (title, author, date); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (tab-indented lines, the source after a dash)') },
    spans: { unread: 'a txt2tags table has no merged cells written here: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: { unread: PINNED('steps, written as plain text numbered lines through the fallback, not a + list') },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in a ``` area)') },
    title: { unread: PINNED('title (the first header line); the registry writes the body alone') },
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
