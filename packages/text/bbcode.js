// SPDX-License-Identifier: Apache-2.0
// toBBCode: a PortableDoc document as BBCode, the markup phpBB, vBulletin, XenForo, Steam and game
// forums take. Headings as [size=] and [b] by level, or [h1] to [h3] in Steam's flavour; [b], [i],
// [u], [s] and [code] inline; [url=address]words[/url] for an http or https link only, any other
// link its words; [list] and [list=1] ([olist] in Steam's) with [*] items; [quote] for quotes and
// callouts; [code] blocks; [table] in Steam's flavour, else a table as aligned text in [code];
// [img] for an http or https image only; the doc's notes as a numbered list at the end. Each field
// is read as the plain-text writer reads it, as toTextile does, so the word test
// (writers-keep-words.test.mjs) holds this writer to the same words. A [ of the doc's text that
// could open a tag has a zero-width space after it, so no forum reads it as a tag, and code has
// one in each [/code. A paragraph whose first line is all in bold has one before it, so it reads
// back as no heading.
// Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/** The flavours: phpBB's tags, which vBulletin and XenForo read too, and Steam's, which add headings and tables. */
const FLAVORS = {
  phpbb: { strike: 's', ordered: '[list=1]', orderedEnd: '[/list]', headings: false, tables: false, rule: '────────' },
  steam: { strike: 'strike', ordered: '[olist]', orderedEnd: '[/olist]', headings: true, tables: true, rule: '[hr][/hr]' },
};
// The flavour of the one call writing now, and whether its words go in a [code] grid, with no tags.
let F = FLAVORS.phpbb;
let bare = false;

const ZWSP = '\u200b';
/** Text a forum shows as written: a [ that is no footnote marker [n] gets a zero-width space after it. */
const esc = (s) => str(s).replace(/\[(?!\d+\])/g, `[${ZWSP}`);
/** Code as written, but for each [/code, which would end the [code] early. */
const codeEsc = (s) => str(s).replace(/\[(?=\/code)/gi, `[${ZWSP}`);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map((l) => l.split('\n').map((x) => x.trim()).filter(Boolean).join('\n')));
/** A tag around words, the spaces around them kept outside. */
function wrap(tag, s, attr = '') {
  const core = s.trim();
  if (core === '' || bare) return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}[${tag}${attr}]${core}[/${tag}]${s.slice(lead + core.length)}`;
}

// Inline content is built as pieces and joined once. Each tag round words wrapped the whole string
// again, trimming it and copying it, so words deep in nested marks took their depth times their
// length. A piece knows its length, the white space it starts and ends with, and whether it is all
// white space, so a tag finds its place without reading the words again. Tags hold no white space.
const piece = (s) => {
  const lead = s.length - s.trimStart().length;
  const blank = lead === s.length;
  return { s, len: s.length, lead, trail: blank ? lead : s.length - s.trimEnd().length, blank };
};
const EMPTY = piece('');
function pieces(kids) {
  if (kids.length === 1) return kids[0];
  let len = 0;
  let blank = true;
  for (const k of kids) {
    len += k.len;
    blank &&= k.blank;
  }
  let lead = 0;
  for (const k of kids) {
    lead += k.blank ? k.len : k.lead;
    if (!k.blank) break;
  }
  let trail = 0;
  for (let i = kids.length - 1; i >= 0; i--) {
    trail += kids[i].blank ? kids[i].len : kids[i].trail;
    if (!kids[i].blank) break;
  }
  return { kids, len, lead, trail, blank };
}
/** `wrap` on pieces: the tag round the words, the white space round them outside. */
function wrapped(tag, x, attr = '') {
  if (x.blank || bare) return x;
  const open = `[${tag}${attr}]`;
  const close = `[/${tag}]`;
  return { wrap: x, open, close, len: x.len + open.length + close.length, lead: x.lead, trail: x.trail, blank: false };
}
/**
 * Pieces as one string, in one pass. A tag opens before the first word of what it wraps and
 * closes after the last, so white space read since the last word is held back: closes go before
 * it and opens after it, as `wrap` puts them.
 */
function joined(x) {
  let out = '';
  let held = '';
  let opens = '';
  let closes = '';
  const walk = (y) => {
    if (y.wrap) {
      opens += y.open;
      walk(y.wrap);
      closes += y.close;
    } else if (y.kids) {
      for (const k of y.kids) walk(k);
    } else if (y.blank) {
      held += y.s;
    } else {
      out += `${closes}${held}${y.s.slice(0, y.lead)}${opens}${y.s.slice(y.lead, y.len - y.trail)}`;
      held = y.s.slice(y.len - y.trail);
      opens = '';
      closes = '';
    }
  };
  walk(x);
  return `${out}${closes}${held}`;
}
// The words of pieces with the white space round them cut, read only to the length they must have.
const trimmedIs = (x, s) => x.len - x.lead - x.trail === s.length && (x.blank ? '' : joined(x).trim()) === s;
const bold = (s) => (nonblank(s) ? wrap('b', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const WEB = /^https?:\/\/[^/\s]/i;
// An address in [url=…] or [img]: what would end it percent-encoded.
const urlEsc = (u) => u.replace(/[\s"'<>[\]\u200b]/g, (c) => encodeURIComponent(c));
/**
 * [url=address]words[/url] for an http or https address. An unsafe one is its words alone; any
 * other safe one (mailto:, a path, a #section) is its words and the address after them as text,
 * as plain text writes it, since a forum post has no place it could lead. The words are pieces.
 */
function link(url, label) {
  if (url === null) return label;
  if (!WEB.test(url) || bare) return label.blank || trimmedIs(label, esc(url)) ? piece(esc(url)) : pieces([label, piece(` (${esc(url)})`)]);
  return label.blank ? piece(`[url]${urlEsc(url)}[/url]`) : wrapped('url', label, `=${urlEsc(url)}`);
}
// Inline code on one line; code of only spaces is a space, so the words beside it stay apart.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return bare ? esc(s) : `[code]${codeEsc(s)}[/code]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const tagOf = (w) => ({ strong: 'b', em: 'i', u: 'u', s: F.strike })[w];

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
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': wraps.push('u'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  const out = piece(wrapAll(wraps, code ? mono(text) : esc(text)));
  return url === undefined ? out : link(url, out);
}
// The tags of `ws` round the words, the first innermost: wrap after wrap, read once. Each wrap's
// trim read the whole run again, so a long run under many marks took their product; tags are no
// white space, so the run's own trim says where every one of them goes.
function wrapAll(ws, s) {
  if (ws.length === 0 || bare) return s;
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const tags = ws.map(tagOf);
  const open = tags.map((tag) => `[${tag}]`).reverse().join('');
  const close = tags.map((tag) => `[/${tag}]`).join('');
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}

/** Inline content as BBCode, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
const inline = (nodes) => joined(inlinePieces(nodes));
function inlinePieces(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return piece(esc(TOO_DEEP));
  if (typeof nodes === 'string' || typeof nodes === 'number') return piece(esc(str(nodes)));
  if (Array.isArray(nodes)) return pieces(unwrap(nodes).map((n) => inlinePieces(n, depth + 1, linked)));
  if (!isMap(nodes)) return EMPTY;
  const n = nodes;
  const kids = (inLink = linked) => inlinePieces(asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrapped('b', kids());
    case 'em': case 'italic': return wrapped('i', kids());
    case 'strike': case 's': case 'strikethrough': return wrapped(F.strike, kids());
    case 'underline': return wrapped('u', kids());
    case 'code': return piece(mono(codeValue(n)));
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return piece(esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim()));
    case 'blockref': return piece(esc(`^${str(n.anchor)}`));
    case 'tag': return piece(esc(`#${str(n.name)}`));
    case 'chip': return piece(esc([str(n.text), str(n.note)].filter(Boolean).join(' — ')));
    case 'valueref': return piece(esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback)));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inlinePieces(run, depth + 1, linked) : piece(esc(objectText(n)));
    }
  }
}

/* ── blocks ── */

const HEADING_TYPES = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = HEADING_TYPES[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(HEADING_TYPES, b.type));
// phpBB's sizes are percents: 200 for a level 1, 150 for 2, 120 for 3, bold alone below.
const SIZES = { 1: 200, 2: 150, 3: 120 };
/** Words as a heading of `level`: [h1] to [h3] where the flavour has them, else [size=] and [b]. */
function headingOf(level, t) {
  if (F.headings && level <= 3) return `[h${level}]${t}[/h${level}]`;
  const b = `[b]${t}[/b]`;
  return !F.headings && SIZES[level] ? `[size=${SIZES[level]}]${b}[/size]` : b;
}
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : headingOf(levelOf(b), t);
}

// [list] or [list=1] ([olist]) round its [*] items, a checklist's box ☐ or ☒; an item's other
// blocks, a nested list too, on their own lines under its words.
function list(b, c, ordered = b.ordered === true) {
  const out = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1, boxed: true })).filter((s) => s !== '');
    out.push(join([`[*]${box}${oneLine(inline(itemContent(it)))}`.trimEnd(), ...kids], '\n'));
  }
  if (!out.length) return '';
  return join([ordered ? F.ordered : '[list]', ...out, ordered ? F.orderedEnd : '[/list]'], '\n');
}

const quoted = (parts) => {
  const inner = join(parts, '\n');
  return inner === '' ? '' : `[quote]\n${inner}\n[/quote]`;
};
// A callout: a [quote] led by its tone's label (and title) in bold, then its content and body.
const callout = (b, c) => quoted([bold(calloutLabel(b)), lines(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], { ...c, boxed: true })]);

// A reader drops one line end right after [code], as posts write [code] on a line of its own; a
// source that starts with a line end gets one more, so its blank lines read back whole. The last
// line ends are cut in one pass from the end: /\n+$/ tried each line end of a run as a start, so a
// long run took quadratic time.
function code(source) {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  return src.trim() === '' ? '' : `[code]${src.startsWith('\n') ? '\n' : ''}${codeEsc(src)}[/code]`;
}

// BBCode has no maths: an equation is its TeX as code, a displayed one a block of its own.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : mono(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = inline(body(b)).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  return quoted([!bare && readsAsCodeBlock(t) ? `${ZWSP}${t}` : t, cite && `— ${esc(oneLine(cite))}`]);
}

// [img]address[/img] for a web image, its alt in italics under it. An unsafe image is its alt
// alone; any other safe one (a path beside the doc) its alt and the path as text, as plain text writes it.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  const cap = esc(oneLine(str(caption)));
  if (url === null || !WEB.test(url)) return lines([url === null ? alt : alt ? `${alt} (${esc(url)})` : esc(url), cap].filter(Boolean).join('\n\n'));
  return join([`[img]${urlEsc(url)}[/img]`, wrap('i', alt), wrap('i', cap)], '\n');
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', wrap('i', caption)]);
}

const width = (s) => [...s.replace(/\u200b/g, '')].length;
// [table] with [tr], [th] and [td] where the flavour has tables; else the grid as text in [code],
// each column padded to its widest cell and parted by |, a line of - under the head; there a
// cell's words carry no tags, which [code] would show as written.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const grid = [...(head.length ? [head] : []), ...cells];
  // Each cell value written once: a keyed table's columns may share a key, so every row holds one
  // value in each of them, and writing it again per column took the value's length times the count.
  const written = new Map();
  const cell = (v) => {
    if (!written.has(v)) written.set(v, oneLine(inline(cellContent(v))));
    return written.get(v);
  };
  bare = !F.tables;
  let rows;
  try {
    rows = grid.map((r) => Array.from({ length: n }, (_, j) => cell(r[j] ?? '')));
  } finally {
    bare = false;
  }
  if (F.tables) {
    const tr = (r, tag) => `[tr]${r.map((x) => `[${tag}]${x}[/${tag}]`).join('')}[/tr]`;
    return ['[table]', ...rows.map((r, i) => tr(r, i === 0 && head.length ? 'th' : 'td')), '[/table]'].join('\n');
  }
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, width(r[j])), 1));
  // The last column unpadded: a row's end is cut, so its padding was written only to be cut, a
  // long last cell's width again in each row. A cell has no white space at its ends.
  const text = rows.map((r) => r.map((x, j) => (j === n - 1 ? x : x + ' '.repeat(widths[j] - width(x)))).join(' | ').trimEnd());
  if (head.length) text.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('-+-'));
  return `[code]${text.join('\n')}[/code]`;
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes, a numbered list at its end; another footnote block's notes are numbered lines in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : notesOf(b).map((t, i) => (t ? `${i + 1}. ${esc(t)}` : '')).filter(Boolean).join('\n'));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in [code].
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

// fromBBCode reads a line all in bold, with no link or code, as a heading where it reads headings:
// at the top of the post, in no [quote] or [list]. A paragraph there whose first line would read so
// gets a zero-width space before it, as a [ of the text gets one after it, and the reader drops it
// again, the lines under it staying in the paragraph. Both read the line by one rule: one run of
// zero-width spaces at its very start, right before a tag, is no word; every other word must be in
// [b], and no [url] or [code] be in the line.
const MARK_TAGS = /\[(\/?)(b|i|u|s|strike|url|code)(?:=[^\]]*)?\]|\s+|[^[\s]+|\[/gy;
const LEAD_MARK = /^\u200b+(?=\[)/;
function readsAsHeading(text) {
  const nl = text.indexOf('\n');
  const s = nl < 0 ? text : text.slice(0, nl);
  if (s === '') return false;
  let b = 0;
  let worded = false;
  MARK_TAGS.lastIndex = LEAD_MARK.exec(s)?.[0].length ?? 0;
  for (let m; (m = MARK_TAGS.exec(s)); ) {
    if (m[2]) {
      if (m[2] === 'url' || m[2] === 'code') return false;
      if (m[2] === 'b') b += m[1] ? -1 : 1;
    } else if (/\S/.test(m[0])) {
      if (b <= 0) return false;
      worded = true;
    }
  }
  return worded;
}
// fromBBCode reads a [code] as a code block when it is the first word of its paragraph and nothing
// but spaces follow its [/code] on the line. A paragraph whose inline code would read so gets a
// zero-width space before it, and the reader drops it again. Both read the line by one rule: one
// run of zero-width spaces at its very start, then spaces and the tags that open a mark or a link,
// then [code]; after its [/code], spaces to the line's end. One pass, no backtracking.
const CODE_FIRST = /\u200b*(?:[ \t]|\[(?:b|i|u|s|strike|url=[^\]\n]*)\])*\[code\]/y;
const LINE_END = /[ \t]*(?:\n|$)/y;
function readsAsCodeBlock(s) {
  CODE_FIRST.lastIndex = 0;
  if (!CODE_FIRST.test(s)) return false;
  const end = s.indexOf('[/code]', CODE_FIRST.lastIndex);
  if (end < 0) return false;
  LINE_END.lastIndex = end + 7;
  return LINE_END.test(s);
}
const prose = (b, c) => {
  const s = lines(inline(body(b)));
  if (bare) return s;
  // In a list item or a callout the paragraph goes on the line under the item's or label's words,
  // in the same paragraph as the reader reads it, where no [code] reads as a code block.
  return !c.boxed && (readsAsHeading(s) || readsAsCodeBlock(s)) ? `${ZWSP}${s}` : s;
};

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: prose,
  ingress: prose,
  eyebrow: prose,
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => F.rule,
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

/** Blocks one level below the context's. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/**
 * The document as BBCode: the title as a level 1 heading (none when the first block is a heading
 * saying it), then the blocks, then the doc's footnotes as a numbered list. `flavor` is phpbb (the
 * default, for phpBB, vBulletin, XenForo and most forums) or steam.
 */
export function toBBCode(doc, { flavor = 'phpbb' } = {}) {
  if (!Object.hasOwn(FLAVORS, flavor)) throw new RangeError("toBBCode: flavor must be 'phpbb' or 'steam'");
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? notesOf(notesBlock) : [];
  F = FLAVORS[flavor];
  try {
    const c = { depth: 0, notesBlock };
    // Each note its own item, an empty one too, so the nth item is note n.
    const ends = notes.some(Boolean) ? join([F.ordered, ...notes.map((t) => `[*]${esc(t)}`), F.orderedEnd], '\n') : '';
    const out = join([named && !said ? headingOf(1, esc(named)) : '', ...all.map((b) => block(b, c)), ends]);
    return out === '' ? '' : `${out}\n`;
  } finally {
    F = FLAVORS.phpbb;
  }
}
