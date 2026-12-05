// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: a doc as txt2tags markup (.t2t), which the txt2tags tool turns into man pages,
// LaTeX and HTML sites. Its row of the render formats (formats.js) and its writer in the registry
// (scripts/lib/writers.mjs): this file is the whole of it. The three header lines (title, meta.author,
// meta.date; an empty first line when there is no title), = to ===== headings with [id], ** // __ -- and
// `` marks, [words url] links, [src] images, - + and : lists nested by indent and closed by an empty item,
// | rows with || on the head row, ``` areas, tab-indented quotes, a callout as a quote led by its tone in
// bold, and 20 dashes for a divider. Doc text goes through one escape, esc: each run txt2tags reads as
// markup is wrapped in "" raw marks (a run of quotes in '' tagged ones), so it shows as written.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

const RISK = /(?:\*{2,}|\/{2,}|_{2,}|-{2,}|`{2,}|'{2,}|%%|[[\]|])+|"{2,}/g;
// A line txt2tags would open a title, a list item, a comment or a table row with.
const LINE_START = /^(?:[=%|]|[-+:](?=\s|$))/;
const URL_RUN = /(?:https?|ftp):\/\/[^\s"'[\]|`*]+/g;
const escRun = (s) => s.replace(RISK, (m) => (m[0] === '"' ? `''${m}''` : `""${m}""`));
/** Text as txt2tags shows it as written: the one escape every word of the doc goes through. */
function esc(s) {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    if (/\/\/|__|--/.test(m[0].slice(m[0].indexOf('//') + 2))) continue;
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => l.trim().replace(LINE_START, (m) => `""${m}""`)).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark hugs its words, the spaces around stay outside, as txt2tags reads a mark only next to a word.
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(s))) : '');
const ital = (s) => (nonblank(s) ? effect('//', esc(oneLine(s))) : '');
const urlEsc = (u) => u.replace(/[\s[\]"|]/g, (ch) => encodeURIComponent(ch));

/* ── inline ── */

// [words url]; words holding a bracket are written escaped before the bare address. A refused address is its words.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(str(href).trim());
  if (url === null) return esc(words);
  return /[[\]]/.test(words) ? `${esc(words)} ${urlEsc(url)}` : `[${words || urlEsc(url)} ${urlEsc(url)}]`;
}
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', underline: '__', highlight: '__', strike: '--', s: '--', strikethrough: '--' };
// ``code`` on one line; code holding `` is escaped text, as the mark cannot hold it.
const mono = (v) => {
  const s = oneLine(v);
  return s === '' ? '' : s.includes('``') ? esc(s) : `\`\`${s}\`\``;
};
function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  let url;
  const wraps = [];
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
  let out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(w, out);
  return out;
}
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n])).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARK_OF[type], inline(asList(n.children), depth + 1, linked));
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? inline(asList(n.children), depth + 1, true) : link(n.href, inlineText(asList(n.children)));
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
// = words =[id], = to =====; a title takes no marks, so its words are written as they are, on one line.
function heading(b) {
  const n = LEVELS[b.type] ?? Number(b.level);
  const eq = '='.repeat(Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 5) : 2);
  const t = oneLine(inlineText(body(b))).replace(/^=+|=+$/g, '').trim();
  const id = typeof b.id === 'string' && /^[\w-]+$/.test(b.id) ? `[${b.id}]` : '';
  return t === '' ? '' : `${eq} ${t} ${eq}${id}`;
}
// A list of bold terms over paragraphs, as importers write a definition list.
const isBold = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBold(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// One line an item, two spaces a level, closed by an empty item; an item's other blocks join its line,
// and a term's definition goes on the lines under it, two spaces in.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (items.length === 0) return '';
  const pad = '  '.repeat(c.level);
  const out = [];
  const defs = !ordered && b.task !== true && items.every(isTerm);
  const mark = defs ? ':' : ordered ? '+' : '-';
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = defs ? esc(oneLine(inlineText(itemContent(it)))) : oneLine(inline(itemContent(it)));
    let line = `${pad}${mark} ${box}${words || '\u00a0'}`;
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (!nested && !defs) line += ` ${oneLine(s)}`;
      else {
        out.push(line);
        line = nested ? s : `${pad}  ${oneLine(s)}`;
      }
    }
    out.push(line);
  }
  return [...out, `${pad}${mark}`].join('\n');
}
const tabbed = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => `\t${l.trim()}`).join('\n');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => tabbed(join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n'));
const callout = (b, c) => tabbed(join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n'));
// A ``` area, the source as written; a line of only ``` gets a space before it, so it cannot close the area.
function code(source) {
  const src = str(source).replace(/\n+$/, '').replace(/^\n+/, '');
  return src.trim() === '' ? '' : `\`\`\`\n${src.replace(/^```[ \t]*$/gm, ' $&')}\n\`\`\``;
}
// [src] for an image file txt2tags knows, else a link to it; the alt and caption in italics under it.
function image(b, caption = '') {
  const url = nonblank(b.src) === '' ? null : safeImageUrl(nonblank(b.src));
  const words = [...new Set([oneLine(b.alt), oneLine(caption)].filter(Boolean))].map(ital);
  if (url === null) return join(words, '\n');
  const at = urlEsc(url);
  return join([/\.(?:png|jpe?g|gif|bmp|svg|webp|eps)$/i.test(at) ? `[${at}]` : `[${at} ${at}]`, ...words], '\n');
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', ital(b.caption)]);
}
const cell = (x) => oneLine(inline(cellContent(x))) || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, bar = '|') => `${bar} ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ')} |`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r))].join('\n');
}
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : '')).filter(Boolean);
const footnote = (b) => (notesOf(b).length ? [...notesOf(b).map((t) => `+ ${esc(t)}`), '+'].join('\n') : '');
// A block with no form here: its plain text as paragraphs, an equation in it as its TeX in ``code``.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);
const prose = (b) => para(inline(body(b)));
const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
  paragraph: prose, ingress: prose, eyebrow: prose,
  blockquote: (b) => quote(b), quote: (b) => quote(b), pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation: (b) => (b.display === true ? code(str(b.tex).trim()) : mono(b.tex)),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '-'.repeat(20),
};
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).replace(/\s+$/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/**
 * The document as a .t2t file: the three header lines (title, meta.author, meta.date), or an empty first
 * line when it has no title, a blank line, then the blocks. `body: true` leaves the header out, as Zim's
 * body does: the text alone, for a writer that reads only the doc's words.
 */
export function toTxt2tags(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0, level: 0 })));
  const text = out === '' ? '' : `${out}\n`;
  if (bare) return text;
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) ? oneLine(doc.title) : '';
  const author = asList(meta.author).concat(typeof meta.author === 'string' ? [meta.author] : []).map(oneLine).filter(Boolean).join(', ');
  return `${title ? `${title}\n${author}\n${oneLine(meta.date)}\n` : '\n'}\n${text}`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup (.t2t), which txt2tags turns into man pages, LaTeX and HTML', key: 'txt2tags', ending: 't2t', mcp: true, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: its "" raw marks part markup, never words. The body without its header, as Zim's row writes its body.
    { order: 209, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 'txt2tags', write: (blocks) => ({ output: toTxt2tags(blocks, { body: true }) }) },
  ],
};

const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;
// What each writers-keep test reads of this file's registry writer: the losses it declares and how the format shows what a test checks.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: 'no txt2tags reader in this test yet: a heading carries [id] only for its own id, and packages/text/txt2tags-writer.test.mjs pins it' },
    'block-ids': { noAnchors: 'txt2tags has an anchor for a heading only, none for another block' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` areas with no language, a line of only ``` one space in)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` area') },
    diagrams: { unread: PINNED('code, where a diagram is its source in a ``` area or its plain text') },
    embeds: { unread: PINNED('links ([words url] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which txt2tags has none of: a displayed equation's TeX in a ``` area, an inline one's in ``code``") },
    escape: { unread: PINNED('escapes (each run txt2tags reads as markup in "" raw marks, a run of quotes in \'\' tagged ones)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a + list where the footnote block is)') },
    images: { unread: PINNED('images ([src] for an image file, the alt and caption in italics under it)') },
    'item-blocks': { unread: PINNED("lists, where an item's other blocks join its line") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words url], with no title") },
    lists: { unread: PINNED('lists (- + and : nested by indent, each closed by an empty item, ☐ and ☒ boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ -- and ``code``; sup and sub as plain words)') },
    meta: { unread: PINNED('header (title, meta.author and meta.date lines); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (tab-indented lines, the source after a — on the last)') },
    spans: { unread: 'a txt2tags table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for (a diff, a stat, a chart, …), dropped to their plain text as paragraphs') },
    steps: { unread: "txt2tags has no steps: they are written as plain text's numbered lines through the fallback, which this test cannot read as a list" },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in a ``` area)') },
    title: { unread: PINNED("title (the header's first line); the registry writes the body alone, and txt2tags has no place for a language") },
    words: {
      listed: [
        ['tone', "a setting, written as its label, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting: a txt2tags ``` area has no language; the schema types it as a plain string, so the test cannot tell its kind"],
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
