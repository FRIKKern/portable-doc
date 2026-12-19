// SPDX-License-Identifier: Apache-2.0
// render --format muse: a doc as Emacs Muse text, the markup Amusewiki publishes books and libraries
// from. Its row of the render formats (formats.js) and its writer in the registry
// (scripts/lib/writers.mjs); the writer is here too. #title, #author, #date and #lang directives from
// the doc's title and meta, then * to ***** headings; *emphasis*, **strong**, _underline_ and =code=;
// [[address][words]] links and [[src][alt]] images; - and 1. lists nested by indent, term :: definition
// for bold terms; || head and | body table rows; <src lang="x"> or <example> code; <quote> for quotes
// and callouts (the tone in **bold** first); [n] footnotes with their texts at the end; ---- for a
// divider. Doc text goes through one escape, esc: each run of Muse markup (* _ = [ ] < > { } # | ~ ::,
// and a list, comment or rule mark at a line's start) is wrapped in <verbatim>, so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A list, comment or rule mark where a line starts (-, ;, 1. or ----), and a run of markup anywhere
// with the marks that join its last character, so no cluster is cut.
const LINE_MARK = /^([ \t]*)(-(?=[\s-]|$)|;|\d+\.(?=\s|$))/gm;
const MARKUP = /(?:[*_=[\]<>{}#|~]|::)+[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
const starts = (s) => s.replace(LINE_MARK, '$1<verbatim>$2</verbatim>');
/**
 * Text as Muse shows it as written: the one escape every word of the doc goes through. A piece of a
 * line (`whole` false) leaves its start to the line it ends up in, which para and a table row escape.
 */
const esc = (s, whole = true) => {
  const out = str(s).replace(MARKUP, (r) => `<verbatim>${r}</verbatim>`);
  return whole ? starts(out) : out;
};
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// The text with its line ends at the close cut off, in one walk back from the end: /\n+$/ tries again
// from every newline of a long run that something follows, a square in the run's length.
const trimEndNewlines = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
};
// The text with its line ends at the start and its white space at the close cut off, in one walk from each
// end: /^\n+|\s+$/g tries \s+$ again from every space of a long run that something follows, a square in its length.
const trimBlock = (s) => {
  let start = 0;
  while (start < s.length && s.charCodeAt(start) === 10) start++;
  return s.slice(start).trimEnd();
};
// Inline content as one paragraph: its lines trimmed (a line opening with a space is a list or a centred line), a blank one dropped.
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, n) => s.replace(/^(?=.)/gm, ' '.repeat(n));
// An empty <verbatim>, which Muse shows as nothing: it parts a mark's * from the * of a mark at the edge
// of its words, which would otherwise join into one run that reads as neither.
const PARTED = '<verbatim></verbatim>';
// The run of * at one end of `s` (`back` the close): one walk, as long as the run.
function starRun(s, back) {
  let n = 0;
  while (n < s.length && s[back ? s.length - 1 - n : n] === '*') n++;
  return n;
}
/**
 * `s` marked with `mark`, its white space at the edges left outside. A * mark whose words open or close
 * with another * mark's run is parted from it by PARTED, as **_Note:_ this** is **PARTED*Note:* this**:
 * else the reader meets *** and reads strong emphasis that closes nowhere. Only `single`, the words one
 * mark of the other kind whole, is left joined, ***both***, which Muse reads as strong emphasis.
 */
function wrap(mark, s, single = false) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  let open = mark;
  let close = mark;
  if (mark[0] === '*') {
    const head = starRun(core, false);
    const tail = starRun(core, true);
    const joined = single && head + mark.length === 3 && tail + mark.length === 3 && head < core.length;
    if (head && !joined) open += PARTED;
    if (tail && !joined) close = PARTED + close;
  }
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? `**${esc(oneLine(s))}**` : '');
// An address inside [[ ]]: its brackets percent-encoded, so it cannot end the link.
const addr = (u) => u.replace(/\[/g, '%5B').replace(/\]/g, '%5D').replace(/\s/g, '%20');

// The doc's notes, which a [n] after a word marks, and the ones marked: set for one call.
let notes = [];
let used = new Set();
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out += `[${n}]`;
    } else out += esc(parts[i], false);
  }
  return out;
}

/* ── inline ── */

// [[address][words]]; a section of this doc or a refused address is its words alone.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return esc(words);
  return words === '' || words === url ? `[[${addr(url)}]]` : `[[${addr(url)}][${esc(words)}]]`;
}
// =code= when nothing in it would end it or make its line a table row or a term; else <code> around the
// source as written: Muse reads no markup in <code>, so a <verbatim> there would show. Each </, and each
// | or :: after a space, is parted over two <code> runs, which the reader joins again, so no </code> or
// </quote> in the source ends anything and no | or :: makes a table cell or a term.
const PART = /<\/| (?:\||::)/g;
const mono = (v) => {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  return /^[^=<>[\]]+$/.test(s) && !/ (?:\||::)/.test(s) ? `=${s}=` : `<code>${s.replace(PART, (m) => `${m[0]}</code><code>${m.slice(1)}`)}</code>`;
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Strike has no Muse mark: <del> is Amusewiki's alone. Its words stay, unmarked.
const MARK_OF = { bold: '**', strong: '**', italic: '*', em: '*', underline: '_', u: '_', strike: '', s: '', strikethrough: '', sup: '', superscript: '', sub: '', subscript: '', var: '*' };

function leaf(n, linked, held = '') {
  let value = leafValue(n);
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
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : code ? mono(value) : text(value);
  // One mark of each kind, and none the words are already in: Muse reads *** as strong emphasis, never
  // as two marks of one kind. The leaf's words are one piece, so its strong and em join as ***both***
  // (code in them too: ***=a*b=***), never parted, where a * in the code would close the em.
  for (const w of [...new Set(wraps)]) if (!held.includes(` ${w} `)) out = wrap(w, out, true);
  return out;
}

/** Inline content as Muse, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
// Pieces side by side, PARTED between two whose * runs would meet (*a* then *b* as *a*PARTED*b*, not
// *a**b*), and as well between two = or two _ (=a= then =b= as =a=PARTED=b=, not =a==b=, which the
// reader takes for one code holding a==b). Doc text never ends or opens with a bare * = or _, which esc
// puts in <verbatim>, so only a mark's own edge is parted. Each piece's last character is kept as it is
// joined, so no joined text is looked at again. A mark that opens right after a letter or digit is
// parted from it too (ab then bold c as ab<verbatim></verbatim>**c**, not ab**c**): Muse opens a mark
// only after no letter, so ab**c** reads as the words ab**c** and the mark is lost.
const MEETS = new Set(['*', '=', '_']);
const WORD = /[\p{L}\p{N}]/u;
function joinParted(pieces) {
  let out = '';
  let last = '';
  for (const p of pieces) {
    if (p === '') continue;
    out += MEETS.has(p[0]) && (last === p[0] || WORD.test(last)) ? PARTED + p : p;
    last = p.at(-1);
  }
  return out;
}
// `held`: the marks the words are already in, each between spaces; a mark inside its own kind is not
// written again, as Muse has no way to mark words twice with one mark.
function inline(nodes, depth = 0, linked = false, held = '') {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return joinParted(unwrap(nodes).map((n) => inline(n, depth + 1, linked, held)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (h = held) => inline(asList(n.children), depth + 1, linked, h);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) {
    const mark = MARK_OF[type];
    if (!mark || held.includes(` ${mark} `)) return kids();
    const inner = unwrap(asList(n.children));
    return wrap(mark, kids(`${held} ${mark} `), inner.length === 1);
  }
  switch (type) {
    case 'text': return leaf(n, linked, held);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '<br>\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, held) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? Math.min(n, 5) : 2;
}
// * to *****, by level; inside a list or another block Muse has no heading: its words in bold.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  return c.depth > 0 ? wrap('**', words) : `${'*'.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// The blocks under an item, each indented to the item's words, so Muse reads them as part of it.
const under = (list, c, width) => asList(list).map((k) => indent(block(k, { ...c, depth: c.depth + 1, item: true }), width)).filter(Boolean);

// - or 1. items, one space in at the top (Muse reads a list only there), nested by indent.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  let out;
  if (!ordered && b.task !== true && items.every(isTerm)) {
    out = items.map((it) => `${esc(oneLine(inlineText(itemContent(it))))} :: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd()).join('\n');
  } else {
    const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
    out = items.map((it, i) => {
      const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
      const mark = ordered ? `${start + i}.` : '-';
      const words = indent(para(inline(itemContent(it))), mark.length + 1).trimStart();
      return [`${mark} ${box}${words}`.trimEnd(), ...under(listChildren(it), c, mark.length + 1)].join('\n');
    }).join('\n');
  }
  return c.item ? out : indent(out, 1);
}

// <quote> around the words: a callout's tone label and title in bold first, a quote's source last.
function quotation(parts) {
  const inside = join(parts);
  return inside === '' ? '' : `<quote>\n${inside}\n</quote>`;
}
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// <src lang="x"> with a language, <example> without; a closing tag in the source gets a space, so it stays the source's.
function code(source, lang = '') {
  const src = trimEndNewlines(str(source));
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  const tag = /^[\w+#.-]{1,40}$/.test(l) ? 'src' : 'example';
  const kept = src.replace(/<\/(src|example)>/gi, '</$1 >');
  return tag === 'src' ? `<src lang="${l}">\n${kept}\n</src>` : `<example>\n${kept}\n</example>`;
}
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : inlineMath(tex);
}

// [[src][alt]]; with a caption, the caption in *emphasis* under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([alt ? `[[${addr(url)}][${esc(alt)}]]` : `[[${addr(url)}]]`, cap && `*${esc(cap)}*`]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `*${esc(cap)}*`]);
}

// Rows one space in, the head's cells parted by ||, the body's by |, a caption as |+ … +|.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, sep) => starts(` ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(` ${sep} `)}`.trimEnd());
  const cap = oneLine(caption);
  return [...(cap ? [` |+ ${esc(cap)} +|`] : []), ...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// The notes at the end, each [n] and its text: Muse sets them as footnotes, marked or not.
const noteLines = (list) => list.map((t, i) => `[${i + 1}] ${t ? esc(t) : '—'}`).join('\n\n');

// Another block: its plain text as paragraphs, each equation in it kept as =code=.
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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), ...asList(fieldOf(b, 'children')).map((k) => block(k, { ...c, depth: c.depth + 1 })), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...asList(fieldOf(b, 'blocks')).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? '' : join(notesOf(b).map((t, i) => esc(`[${i + 1}] ${t || '—'}`)))),
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return trimBlock((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

const metaText = (v) => oneLine(Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/**
 * The document as Muse text: its #directives, a blank line, the blocks, and the footnotes' texts at the
 * end. `body: true` writes the blocks and footnotes alone, with no directives, for a writer that reads
 * only the doc's words, each once.
 */
export function toMuse(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), noteLines(notes)]);
    const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
    const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) || metaText(meta.title) : '';
    const lang = metaText(meta.lang).replace(/[^\w-]/g, '');
    const directives = bare ? [] : [
      title && `#title ${esc(title)}`,
      metaText(meta.author) && `#author ${esc(metaText(meta.author))}`,
      metaText(meta.date) && `#date ${esc(metaText(meta.date))}`,
      lang && `#lang ${lang}`,
    ].filter(Boolean);
    const text = join([directives.join('\n'), out]);
    return text === '' ? '' : `${text}\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}

export const writer = {
  order: 238,
  format: {
    // Not a playground tab yet. An image is an address Amusewiki reads; nothing is read here.
    name: 'muse', writer: '@portable-doc/text toMuse', about: 'Emacs Muse text, as Amusewiki publishes books and libraries from, with #title directives', key: 'muse', ending: 'muse', mcp: true, options: [], flags: [],
    write: (doc) => toMuse(doc),
  },
  registry: [
    // Muse: the body without the #directives, whose words repeat the title and meta, as Texinfo's row writes its body.
    { order: 218, name: 'Muse', package: '@portable-doc/text', export: 'toMuse', writes: 'muse', write: (blocks) => ({ output: toMuse(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Muse reader yet, it is unread and packages/text/muse-writer.test.mjs pins the form.
const PINNED = (what) => `no Muse reader here yet: packages/text/muse-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Muse: {
    anchors: { noAnchors: 'the Muse writer writes no #anchor line: a #link is its words alone' },
    'block-ids': { noAnchors: 'the Muse writer writes no #anchor line for a block, so no [[#id]] link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (<src lang="x"> with a language, <example> without, a closing tag in the source spaced)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in **bold** over its <src> or <example>') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in <src> or as its plain text') },
    embeds: { unread: PINNED('links ([[address][words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as =code=, a displayed one as its TeX in <example>') },
    escape: { unread: PINNED('escapes (each run of Muse markup in doc text inside <verbatim>)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker after a word kept, every note as [n] and its text at the end)') },
    images: { unread: PINNED('images ([[src][alt]], a caption in *emphasis* under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are its [[address][words]] second part") },
    lists: { unread: PINNED('lists (- and 1. one space in and nested by indent, ☐ and ☒ boxes, term :: definition for bold terms)') },
    marks: { unread: PINNED('marks (*emphasis* **strong** _underline_ =code=; strike, sup and sub have no form)') },
    meta: { unread: PINNED('directives (#title, #author, #date and #lang); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (<quote>, the source on a — line last)') },
    spans: { unread: 'a Muse table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ \d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in **bold**, each code block in <src> or <example>)') },
    title: { unread: PINNED('title (#title and #lang); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a <src> block's lang; the schema types it as a plain string, so the test cannot tell its kind"],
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
