// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: a doc as txt2tags markup (.t2t), which the txt2tags tool turns into man pages,
// LaTeX and HTML sites. The three header lines (title, author, date; an empty first line when there is no
// title), = to ===== headings with [anchor] for a heading's own id, **bold** //italic// __underline__
// --strike-- ``mono``, [words url] links, an image as [src], - + and : lists nested by indent and closed
// by an empty item, | tables with || on the head row, ``` code areas, quotes and callouts as tab-indented
// lines (a callout's tone in bold) and a 20-dash divider. Doc text goes through one escape, esc: a run
// txt2tags would read as markup is wrapped in "" raw marks. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';
import { toPlainText } from '../index.js';

// A word txt2tags would read as a mark: a doubled ** // __ -- `` '' "" or %% (a macro), a [ ] or |, or a
// mark's character at its edge, where it could meet the next run's.
const RISKY = /\*\*|\/\/|__|--|``|''|""|%%|[[\]|]|^[*/_`-]|[*/_`-]$/;
// A line that would open a heading, a comment, a list item or a definition.
const LINE_START = /^(?:[=%]|[-+:](?=\s|$))/;
/** Text as txt2tags shows it as written: the one escape every word of the doc goes through. Each risky word in "" raw marks, a risky line start too. */
function esc(s, lineStart = false) {
  const out = str(s).split(/(\s+)/).map((w) => (w !== '' && !/^\s/.test(w) && RISKY.test(w) ? `""${w}""` : w)).join('');
  return lineStart ? out.split('\n').map((l) => l.replace(LINE_START, '""$&""')).join('\n') : out;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Inline content as the plain-text writer reads it.
const plain = (content) => (typeof content === 'string' ? content : toPlainText([{ type: 'paragraph', content }])).trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A line made of escaped text: a risky start wrapped too.
const atStart = (l) => l.replace(LINE_START, '""$&""');
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around escaped text, spaces outside it, as txt2tags wants no space inside a mark.
function mark(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? mark('**', esc(oneLine(str(s)))) : '');
// ``mono`` takes what it holds as written; one holding `` is written as its escaped words.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('``') || /^[`]|[`]$/.test(s) ? esc(s) : `\`\`${s}\`\``;
}
// An address as one word in [ ]: what would end or part it encoded.
const address = (url) => url.replace(/[\s[\]"]/g, (c) => encodeURIComponent(c));

/* ── inline ── */

// [words url] for an address safeUrl keeps; the words alone for another.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null || words.trim() === '') return words;
  return `[${oneLine(words)} ${address(url)}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', underline: '__', u: '__', strike: '--', s: '--', strikethrough: '--', del: '--' };

function leaf(n, linked) {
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
  return url === undefined ? out : link(url, out);
}

/** Inline content as txt2tags, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
      // Sup, sub and a node no writer knows: every word it holds.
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
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 5) : 2;
}
// = words = at its level; [anchor] after it for a heading's own id txt2tags can hold as a label.
function heading(b) {
  const t = oneLine(inline(body(b)));
  if (t === '') return '';
  const m = '='.repeat(levelOf(b));
  const id = str(b.id);
  return `${m} ${t} ${m}${/^[A-Za-z0-9_-]+$/.test(id) ? `[${id}]` : ''}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: : term, its words under it.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => [...asList(b.items).flatMap((it) => [`${pad}: ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => `${pad}${atStart(oneLine(inline(body(k))))}`)]), `${pad}:`].join('\n');

// One line an item, - or +; an item's lists two spaces further in, its other blocks on the lines under it;
// a checklist's box ☐ or ☒; an empty item of the list's marker closes it.
function list(b, c, ordered, pad = '') {
  const items = asList(b.items);
  if (items.length === 0) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) return definitions(b, pad);
  const marker = ordered ? '+' : '-';
  const inner = `${pad}  `;
  const out = items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const rows = [`${pad}${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, inner) : oneLine(block(k, { ...c, depth: c.depth + 1 }));
      if (s !== '') rows.push(LIST_TYPES.includes(k.type) ? s : `${inner}${atStart(s)}`);
    }
    return rows.join('\n');
  });
  return [...out, `${pad}${marker}`].join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, pad) => (c.depth + 1 >= MAX_DEPTH ? `${pad}${esc(TOO_DEEP)}` : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), pad));

// Each line a tab in: a quote.
const quoted = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `\t${l}`).join('\n');
// A quote's words, its source after a dash.
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quoted([lines(inline(body(b))), cite && `— ${esc(oneLine(cite))}`].filter(Boolean).join('\n'));
// A quote with the tone's label (and title) in bold over the callout's words, then the blocks of its body.
const callout = (b, c) => join([quoted(join([bold(calloutLabel(b)), lines(inline(body(b)))], '\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
// [src] on its own line, which txt2tags shows as the image; its alt text and caption as a paragraph under it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = lines(esc([oneLine(str(b.alt)), oneLine(str(caption))].filter(Boolean).join('\n\n')));
  return url === null || url.startsWith('#') ? words : join([`[${address(url)}]`, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark('//', esc(oneLine(str(b.caption))))]);
}
// | cells |, the head row opened with ||.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, open) => `${open} ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(' | ')} |`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}
// A ``` area shows code as written; code holding a ``` line of its own is ``` lines, one a line.
function code(s) {
  const src = str(s).replace(/\n+$/, '').replace(/^\n+/, '');
  if (src.trim() === '') return '';
  return src.split('\n').some((l) => /^```\s*$/.test(l)) ? src.split('\n').map((l) => `\`\`\` ${l}`).join('\n') : `\`\`\`\n${src}\n\`\`\``;
}
const noteList = (notes) => (notes.some(Boolean) ? [...notes.map((t) => `+ ${t ? esc(t) : '—'}`), '+'].join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ``mono``.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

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
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(itemOf(t, 'code-tabs.tabs[]', 'value'))]))),
  equation: (b) => (b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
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
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).replace(/\s+$/, '').replace(/^\n+/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

// meta.author as one line: a name, or names joined by commas (an object gives its name).
const authorOf = (a) => asList(a).map((x) => oneLine(str(isMap(x) ? x.name : x))).filter(Boolean).join(', ');

/** The document as txt2tags: the three header lines (or an empty first line with no title), the blocks, then the doc's notes. */
export function toTxt2tags(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const whole = isMap(doc) && !Array.isArray(doc);
  const title = whole ? oneLine(str(nonblank(doc.title))) : '';
  const meta = whole && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  if (title === '') return out === '' ? '' : `\n${out}\n`;
  const date = typeof meta.date === 'string' ? oneLine(meta.date) : '';
  return `${[esc(title), esc(authorOf(meta.author)), esc(date)].join('\n')}\n${out === '' ? '' : `\n${out}\n`}`;
}

export const writer = {
  order: 238,
  format: {
    // Not a playground tab yet.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup (.t2t), which txt2tags turns into man pages, LaTeX and HTML', key: 'txt2tags', ending: 't2t', mcp: true, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: its "" raw marks part markup, never words.
    { order: 218, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 't2t', write: (blocks) => ({ output: toTxt2tags(blocks) }) },
  ],
};

// Where no writers-keep test has a txt2tags reader yet, it is unread and packages/text/txt2tags-writer.test.mjs pins the form.
const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;
// Blocks txt2tags has no form for keep their words as paragraphs.
const PLAIN = (what) => `txt2tags has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: 'no txt2tags reader in the anchor test yet: a heading with its own id writes it as =[label], one anchored at its words gets none' },
    'block-ids': { noAnchors: 'txt2tags has a label for a heading only: no other block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a ``` area, no language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` area') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which txt2tags has none of: a displayed equation's TeX as a ``` area, an inline one's in ``mono``") },
    escape: { unread: PINNED('escapes (each risky word in "" raw marks)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; txt2tags cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ([src] on a line of its own, the alt text under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is one line at its words' indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words url], with no title") },
    lists: { unread: PINNED('lists (- + and : nested by indent, each closed by an empty item, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (**bold** //italic// __underline__ --strike-- ``mono``; txt2tags has no sup or sub)') },
    meta: { unread: PINNED('header (the title, author and date lines); the registry writes the body blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as tab-indented lines, the source after a dash)') },
    spans: { unread: 'a txt2tags table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { unread: PLAIN('steps, numbered as plain text writes them') },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (the first header line); the registry writes the body alone, and txt2tags has no place for a language') },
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
