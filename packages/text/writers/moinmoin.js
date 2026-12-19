// SPDX-License-Identifier: Apache-2.0
// render --format moinmoin: a doc as MoinMoin 1.9 wiki text. = to ===== headings with matching closers,
// ''' '' __ ` ^ ,, and --( )-- marks, [[url|words]] links and [[slug|words]] for another doc, {{attachment:}}
// and {{url}} images, lists by a leading space and indent, term:: definitions, || tables with ''' head cells,
// {{{#!lang code}}}, quotes as indented lines, callouts as {{{#!wiki note|caution|important}}}, ---- and
// <<TableOfContents>>. Doc text goes through one escape, esc: each run MoinMoin could read as markup is
// wrapped in {{{ }}} (in ` ` when it holds a brace), and a ! goes before a CamelCase word. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// MoinMoin 1.9's smileys, which it draws as icons when they stand alone.
const SMILEY = /(?<!\S)(?:X-\(|:D|<:\(|:o|:\)\)|:\(|:\)|B\)|;\)|\/!\\|<!>|\(!\)|:-\?|:\\|>:>|\|\)|:-\)\)|:-\(|:-\)|B-\)|;-\)|\|-\)|\(\.\/\))(?!\S)/u.source;
// Runs MoinMoin reads as markup: quote runs, __ ,, ^ ` --( )-- ~- -~ ~+ +~ << >>, and each [ ] { } |.
// A --( is looked for only where its run of - starts or right after a ~- (the one run that ends inside a run
// of -): from any later - it is found only when it is from the first, so a long run of - is read once, not
// once for each - in it.
const RUN = /(?:'{2,}|_{2,}|,{2,}|(?<![^~]-)-{2,}\(|\)-{2,}|~[-+]|[-+]~|<{2,}|>{2,}|[\^`[\]{}|])+/u.source;
// A ! before one is doubled: MoinMoin reads the second as the word's escape, the first as written. Only a
// letter or digit after it goes on the word, as the importer reads it: a __ after it is wrapped, so it ends there.
const CAMEL = /(?<![\p{L}\p{N}_])(?:\p{Lu}[\p{Ll}\p{N}]+){2,}(?![\p{L}\p{N}])/u.source;
const MARKUP = new RegExp(`(${SMILEY}|${RUN})|${CAMEL}`, 'gu');
// A web address in text stays as written, so MoinMoin links it; it ends where MoinMoin's would. It starts where
// the importer's does, after the escape: no letter or digit before it, nor a lone _ (two or more are wrapped).
const URL_RUN = /(?<![\p{L}\p{N}]|(?<!_)_)https?:\/\/[^\s<>"'[\]{}|\\]+/gu;
// A run as text: its braces in ` `, the rest in {{{ }}}; neither form can hold what would close it.
const wrap = (run) => run.replace(/`+|[{}]+|[^`{}]+/g, (p) => (/[{}]/.test(p) ? `\`${p}\`` : `{{{${p}}}}`));
/** Text as MoinMoin shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => {
  const t = str(s);
  const part = (x) => x.replace(MARKUP, (m, run) => (run ? wrap(run) : `!${m}`));
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += part(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + part(t.slice(at));
};
// A line that would open a heading, a rule, a comment, a cell's style or (indented) a list item shows its first characters as written.
const atStart = (l) => l.replace(/^(?:[=#<]|-(?=---))/, wrap);
const atItem = (l) => atStart(l).replace(/^(?:\*|\.|\d+\.|[aAiI]\.)(?=\s|$)/, wrap);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// Code between one more brace than its longest run of }, at least {{{ }}}.
function fenced(text, opener = '') {
  let n = 3;
  for (const r of text.match(/\}+/g) ?? []) if (r.length >= n) n = r.length + 1;
  return `${'{'.repeat(n)}${opener}\n${text}\n${'}'.repeat(n)}`;
}
// A __ or ,, mark's own character at the end of its words would join its closer into a longer run, read early.
// At the start it needs nothing: the closer is searched for after the opener, so ___x__ reads as _x.
const EDGE = { __: '_', ',,': ',' };
// A '' or ''' mark's words ending on a lone ' (a run of two or more is already wrapped, or is a mark inside
// closing) would make its closer a longer run, not read as the closer; a lone ' at the start of an italic's
// words would make its opener ''', read as bold. Those are wrapped. A bold's opener stays ''' before a lone ':
// the importer and MoinMoin read '''' as ''' and a '.
const QUOTE_END = /(?<!')'$/;
const QUOTE_START = /^'(?!')/;
// A mark around escaped text, spaces outside; a mark whose closer the text holds is left off, and its own
// character at the end of the words is wrapped.
function mark([open, close], s) {
  const core = s.trim();
  if (core === '' || (close[0] !== "'" && core.includes(close))) return s;
  const lead = s.length - s.trimStart().length;
  const edge = EDGE[open];
  let words = edge && core.endsWith(edge) ? `${core.slice(0, -1)}${wrap(edge)}` : core;
  if (open[0] === "'") {
    if (QUOTE_END.test(words)) words = `${words.slice(0, -1)}${wrap("'")}`;
    if (open === "''" && QUOTE_START.test(words)) words = `${wrap("'")}${words.slice(1)}`;
  }
  return `${s.slice(0, lead)}${open}${words}${close}${s.slice(lead + core.length)}`;
}
const BOLD = ["'''", "'''"];
const bold = (s) => (nonblank(s) ? mark(BOLD, esc(oneLine(str(s)))) : '');
// `code`, or {{{code}}} for code holding a `; code holding both is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return !s.includes('`') ? `\`${s}\`` : !/[{}]/.test(s) ? `{{{${s}}}}` : esc(s);
}

/* ── inline ── */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const encode = (u) => u.replace(/[\s|[\]{}<>"]/g, (ch) => encodeURIComponent(ch));
// A link's target: another doc (./slug.json) as its slug, #id as is, a file beside the doc as attachment:, an address encoded.
function target(href) {
  const url = safeUrl(href);
  if (url === null) return null;
  const doc = /^\.\/([\w.-]+)\.json(#[\w-]*)?$/.exec(url);
  if (doc) return `${doc[1]}${doc[2] ?? ''}`;
  if (SCHEME.test(url) || url.startsWith('#')) return encode(url);
  const file = url.replace(/^\.\//, '');
  return OUTSIDE.test(file) ? null : `attachment:${encode(file)}`;
}
// [[target|words]]; words holding a | or ] (which would end them) put the link after them. A link with no
// words is [[target]], which MoinMoin shows as its address, so the address is not lost.
function link(href, words) {
  const at = target(href);
  if (at === null) return words;
  if (words.trim() === '') return `${words}[[${at}]]`;
  return /[|\]]/.test(words) ? `${words} [[${at}]]` : `[[${at}|${words.trim()}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const STRIKE = ['--(', ')--'];
const SUP = ['^', '^'];
const SUB = [',,', ',,'];
const MARK_OF = { bold: BOLD, strong: BOLD, italic: ["''", "''"], em: ["''", "''"], underline: ['__', '__'], u: ['__', '__'], strike: STRIKE, s: STRIKE, strikethrough: STRIKE, sup: SUP, superscript: SUP, sub: SUB, subscript: SUB };

// A piece of inline content: `raw` when it shows as that text through the escape alone (no mark, code or link
// around it, or one left off), escaped only once its neighbours are known; else `out`, its written form.
const bare = (raw) => ({ raw: str(raw) });
const written = (out) => ({ out });
const outOf = (p) => (p.raw === undefined ? p.out : esc(p.raw));
// `inner` with `put` written around it: `inner` again when `put` left it as it was (a mark left off, a link refused).
function around(inner, put) {
  const innerOut = outOf(inner);
  const out = put(innerOut);
  return out === innerOut ? inner : written(out);
}

// Where the escaped words end on what the next piece would join: a lone _ or , before the __ or ,, opening a mark
// (read as a longer run), or an address running on into a mark that opens with a character an address can hold.
const ADDRESS_STOP = /[\s<>"'[\]{}|\\]/u;
const ADDRESS = /https?:\/\//gu;
const ADDRESS_BEFORE = /(?:[\p{L}\p{N}]|(?<!_)_)$/u;
function guard(s, next) {
  let out = s;
  if ((out.endsWith('_') && next.startsWith('__')) || (out.endsWith(',') && next.startsWith(',,')) || (out.endsWith("'") && next.startsWith("''"))) out = `${out.slice(0, -1)}${wrap(out.at(-1))}`;
  if (next === '' || ADDRESS_STOP.test(next[0]) || out === '' || ADDRESS_STOP.test(out.at(-1))) return out;
  // The words since the last character an address cannot hold: an address the importer starts there runs to the end.
  let from = out.length;
  while (from > 0 && !ADDRESS_STOP.test(out[from - 1])) from--;
  for (const m of out.slice(from).matchAll(ADDRESS)) {
    const at = from + m.index;
    if (!ADDRESS_BEFORE.test(out.slice(Math.max(0, at - 2), at))) return `${out.slice(0, -1)}${wrap(out.at(-1))}`;
  }
  return out;
}
// Neighbouring pieces of bare text are escaped as one text, so the escape sees the neighbours the importer will.
function joined(pieces) {
  if (pieces.every((p) => p.raw !== undefined)) return bare(pieces.map((p) => p.raw).join(''));
  let out = '';
  let words = null;
  // Whether out ends in a '' or ''' closer, kept from the last written piece: asking out.endsWith would flatten
  // the whole paragraph so far on every piece, a square on a long run of marks and words.
  let quoted = false;
  for (const p of pieces) {
    if (p.raw !== undefined) words = (words ?? '') + p.raw;
    else {
      if (words !== null) out += guard(after(quoted, esc(words)), p.out);
      words = null;
      out += p.out;
      quoted = p.out.endsWith("''");
    }
  }
  return written(words === null ? out : out + after(quoted, esc(words)));
}
// Escaped words right after a '' or ''' closer: a ' they start with would make the closer a longer run, so it is wrapped.
const after = (quoted, s) => (quoted && s.startsWith("'") ? `${wrap("'")}${s.slice(1)}` : s);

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
  // Code holding both a ` and a brace is written as its words, on one line.
  const words = code ? oneLine(str(text)) : text;
  const plain = esc(words);
  let out = code ? mono(text) : plain;
  for (const w of wraps) out = mark(w, out);
  if (url !== undefined) out = link(url, out);
  return out === plain ? bare(words) : written(out);
}

/** Inline content as MoinMoin, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
const inline = (nodes, depth = 0, linked = false) => outOf(piece(nodes, depth, linked));
function piece(nodes, depth, linked) {
  if (depth >= MAX_VALUE_DEPTH) return bare(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return bare(nodes);
  if (Array.isArray(nodes)) return joined(unwrap(nodes).map((n) => piece(n, depth + 1, linked)));
  if (!isMap(nodes)) return bare('');
  const n = nodes;
  const kids = (inLink = linked) => piece(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return around(kids(), (s) => mark(MARK_OF[type], s));
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': {
      const out = mono(codeValue(n));
      const words = oneLine(str(codeValue(n)));
      return out === esc(words) ? bare(words) : written(out);
    }
    case 'link': return linked ? kids() : around(kids(true), (s) => link(str(n.href), s));
    case 'hardBreak': case 'break': return written('<<BR>>');
    case 'wikilink': {
      const words = bare((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
      return linked || !/^[\w.-]+$/.test(str(n.target)) ? words : around(words, (s) => link(`./${str(n.target)}.json`, s));
    }
    case 'blockref': return bare(`^${str(n.anchor)}`);
    case 'tag': return bare(`#${str(n.name)}`);
    case 'chip': return bare([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return bare(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      if (Array.isArray(n.children)) return kids();
      const run = unknownRun(n);
      return run ? piece(run, depth + 1, linked) : bare(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? Math.min(n, 5) : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
// A heading's words between as many = as its level (MoinMoin has five); an = that would close it early is wrapped.
function heading(b) {
  const t = atStart(oneLine(inline(body(b)))).replace(/=$/, wrap);
  const bar = '='.repeat(levelOf(b));
  return t === '' ? '' : `${bar} ${t} ${bar}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: term:: words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b, pad) => asList(b.items).map((it) => `${pad}${atItem(oneLine(esc(inlineText(itemContent(it)))))}:: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd());

// One line an item, a space further in a level: * or 1. (1.#n for a start other than 1), a checklist's
// box ☐ or ☒; an item's other blocks on the lines under it at its words' indent.
function list(b, c, ordered, pad = ' ') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, pad).join('\n');
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return items.map((it, i) => {
    const marker = ordered ? (i === 0 && start !== 1 ? `1.#${start}` : '1.') : '*';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const out = [`${pad}${marker} ${box}${atItem(oneLine(inline(itemContent(it))))}`.trimEnd()];
    for (const k of listChildren(it)) {
      const s = LIST_TYPES.includes(k.type) ? listOf(k, c, `${pad} `) : oneLine(block(k, { ...c, depth: c.depth + 1 }));
      if (s !== '') out.push(LIST_TYPES.includes(k.type) ? s : `${pad}  ${atItem(s)}`);
    }
    return out.join('\n');
  }).join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, pad) => (c.depth + 1 >= MAX_DEPTH ? `${pad}${esc(TOO_DEEP)}` : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), pad));

// The tone as the box's class: note, caution or important; the label in bold, the words and blocks under it.
const CLASS_OF = { warning: 'caution', danger: 'caution', loss: 'caution' };
function callout(b, c) {
  const word = str(b.tone).trim().toLowerCase();
  const cls = ['note', 'caution', 'important'].includes(word) ? word : CLASS_OF[calloutTone(b.tone)] ?? 'note';
  const inner = join([bold(calloutLabel(b)), lines(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return fenced(inner, `#!wiki ${cls}`);
}
// A quote's lines one space in, its source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const words = join([lines(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n');
  return words.split('\n').map((l) => (l.trim() === '' ? '' : ` ${atItem(l)}`)).join('\n');
}
// {{attachment:name|alt}} for a file beside the doc, {{url|alt}} for an address; alt words MoinMoin would
// read as markup go in a paragraph under it instead, as does the caption.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const plainAlt = alt !== '' && esc(alt) === alt;
  const words = lines(esc(join([plainAlt ? '' : alt, oneLine(str(caption))])));
  if (url === null || url.startsWith('#')) return lines(esc(join([alt, oneLine(str(caption))])));
  const file = url.replace(/^\.\//, '');
  if (!SCHEME.test(url) && OUTSIDE.test(file)) return lines(esc(join([alt, oneLine(str(caption))])));
  return join([`{{${SCHEME.test(url) ? '' : 'attachment:'}${encode(file)}${plainAlt ? `|${alt}` : ''}}}`, words]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', mark(["''", "''"], esc(oneLine(str(b.caption))))]);
}
// || cells ||, the head's cells in bold; an empty cell a space, as |||| would join two.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, h) => `||${Array.from({ length: n }, (_, j) => {
    const s = atStart(oneLine(inline(cellContent(r[j] ?? ''))));
    return s === '' ? ' ' : h ? mark(BOLD, s) : s;
  }).join('||')}||`;
  return [...(head.length ? [row(head, true)] : []), ...cells.map((r) => row(r, false))].join('\n');
}
// The source without its last line ends, cut in one walk back from the end: /\n+$/ tried again from
// each line end of a long run inside the source, so a hostile one took time squared.
function trimEndNewlines(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end -= 1;
  return s.slice(0, end);
}
function code(b) {
  const text = trimEndNewlines(codeSource(b));
  if (text.trim() === '') return '';
  const named = str(fieldOf(b, 'lang')).trim();
  const lang = /^[\w+-]+$/.test(named) ? named : text.startsWith('#!') ? 'text' : '';
  return fenced(text, lang && `#!${lang}`);
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => ` ${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in `code`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);
const toc = (b) => `<<TableOfContents${Number.isSafeInteger(b.depth) && b.depth >= 1 && b.depth <= 6 ? `(${b.depth})` : ''}>>`;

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
  code,
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code({ type: 'code', value: str(itemOf(t, 'code-tabs.tabs[]', 'value')), lang: str(t.language) })]))),
  equation: (b) => (b.display === true ? code({ type: 'code', value: str(b.tex).trim() }) : mono(str(b.tex).trim())),
  // An expandable's summary, and each tab's label, in bold over its blocks.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  toc,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The document as MoinMoin 1.9 text: the title as a bold lead line (none when the first heading says it), the blocks, then the doc's notes. */
export function toMoinMoin(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, notesBlock };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet.
    name: 'moinmoin', writer: '@portable-doc/text toMoinMoin', about: 'MoinMoin 1.9 wiki text', key: 'moinmoin', ending: 'moin', mcp: true, options: [], flags: [],
    write: (doc) => toMoinMoin(doc),
  },
  registry: [
    // MoinMoin 1.9: its {{{ }}} and ! escapes part markup, never words.
    { order: 219, name: 'MoinMoin', package: '@portable-doc/text', export: 'toMoinMoin', writes: 'moinmoin', write: (blocks) => ({ output: toMoinMoin(blocks) }) },
  ],
};

// Where no writers-keep test has a MoinMoin reader yet, it is unread and packages/text/moinmoin-writer.test.mjs pins the form.
const PINNED = (what) => `no MoinMoin reader here yet: packages/text/moinmoin-writer.test.mjs pins its ${what}`;
// Blocks MoinMoin has no form for keep their words as paragraphs.
const PLAIN = (what) => `MoinMoin has no form for ${what}: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  MoinMoin: {
    anchors: { noAnchors: 'MoinMoin makes its own heading anchors: a heading gets no id of the doc\'s choosing, and a #link is written as [[#id|words]]' },
    'block-coverage': {
      excused: [['toc', 'MoinMoin builds a contents list from the page\'s own headings: <<TableOfContents>> stands where the block does, and its stored entries are left to it']],
    },
    'block-ids': { noAnchors: 'MoinMoin text written here carries no <<Anchor>>: no block can carry an id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{#!lang … }}}, one more brace than the longest run of } in it)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ }}} block') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math, which MoinMoin 1.9 has none of: a displayed equation's TeX in a {{{ }}} block, an inline one's in `code`") },
    escape: { unread: PINNED('escapes (each run MoinMoin would read as markup in {{{ }}} or ` `, a ! before a CamelCase word)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; MoinMoin 1.9 cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ({{attachment:name|alt}} or {{url|alt}}, alt words it would read as markup under it)') },
    'item-blocks': { unread: PINNED("lists, where a block under an item is one line at its words' indent") },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[target|words]], with no title") },
    lists: { unread: PINNED('lists (a space, then * or 1., nested by indent; term:: words; ☐ and ☒ boxes)') },
    marks: { unread: PINNED("marks (''' '' __ ` ^ ,, and --( )--)") },
    meta: { noPlace: "a wiki page's history holds who wrote it and when; MoinMoin text has no header for it" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words as lines one space in, the source after a dash)') },
    spans: { unread: 'a MoinMoin table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { form: /^\d+\. /m },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it); MoinMoin text has no place for a language') },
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
