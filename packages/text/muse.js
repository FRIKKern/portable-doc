// SPDX-License-Identifier: Apache-2.0
// toMuse: a PortableDoc document as Emacs Muse text, as Amusewiki publishes books and libraries from.
// The #title, #author, #date and #lang directives from the doc, a blank line, then the blocks: * to
// ***** headings, *em* **strong** _underline_ =code= (<del> <sup> <sub> for the rest), [[url][words]]
// links (another doc by its name), [[src][alt]] images, " - " and " 1. " lists nested by indent,
// term :: definition, || head and | body table rows with a |+ caption +|, <src lang="x"> code (or
// <example> with no language), <quote> quotes, a callout as a <quote> with its tone in **bold** first,
// ---- dividers, and the notes as [n] lines at the end. Each field is read as the plain-text writer
// reads it, as toTid does. Doc text goes through one escape, esc: each run of characters Muse reads as
// markup goes in <verbatim> … </verbatim>, so it shows as written. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// The doc's notes, for its [n] markers: set for one call.
let notes = [];

// A run of what opens markup (* _ = [ ] < > { } | ~ #), a :: (a definition), or a line's opening ; or -
// (a comment, a divider). A run holds no letter, so it never holds a </verbatim>.
const MARKUP = /[*_=[\]<>{}|~#]+|:{2,}|^[;-]+/gm;
const escRun = (s) => s.replace(MARKUP, (m) => `<verbatim>${m}</verbatim>`);
/** Text as Muse shows it as written: the one escape every word of the doc goes through. A [n] after a word that names a note stays its marker. */
function esc(s) {
  const parts = str(s).split(/(\[\d{1,4}\])/);
  return parts.map((p, i) => (i % 2 && notes[Number(p.slice(1, -1)) - 1] && /[\p{L}\p{N}.,;:!?)"']$/u.test(parts[i - 1]) ? p : escRun(p))).join('');
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line trimmed (a leading space would open a list), a blank one
// dropped, <br> breaking them.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('<br>\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s[\]<>"]/g, (ch) => encodeURIComponent(ch));
// Another doc beside this one, a relative .json: its name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// A link's words in [[ ]] hold no bracket.
const linkWords = (s) => esc(oneLine(str(s)).replace(/[[\]]/g, ' ').replace(/\s+/g, ' ').trim());
// [[target][words]]: another doc by its name, an address as is; a section of this doc or a refused address is its words.
function link(href, label) {
  const doc = DOC.exec(str(href).trim());
  const url = doc ? null : safeUrl(href);
  const to = doc ? doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[[\]<>"\s]/g, '') : url === null || url.startsWith('#') ? '' : urlEsc(url);
  const words = linkWords(label);
  if (to === '') return esc(oneLine(str(label)));
  return words === '' ? `[[${to}]]` : `[[${to}][${words}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**'], em: ['*'], u: ['_'], s: ['<del>', '</del>'], sup: ['<sup>', '</sup>'], sub: ['<sub>', '</sub>'] };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const wrap = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);
// Inline code on one line in = =, or <code> when it holds a = or a <; code holding </code> is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return !/[=<]/.test(s) ? `=${s}=` : !/<\/code>/i.test(s) ? `<code>${s}</code>` : esc(s);
}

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
  for (const w of wraps) out = wrap(w, out);
  return out;
}

/** Inline content as Muse, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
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
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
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
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'*'.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => ` ${oneLine(esc(inlineText(itemContent(it))))} :: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`).join('\n');

const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
// One line an item, " - " or " 1. ", two more spaces for each level; a checklist's box ☐ or ☒. An
// item's other blocks continue its line after a <br> when they are one plain line, else follow the list.
function list(b, c, level = 0) {
  const items = asList(b.items);
  if (!isOrdered(b) && b.task !== true && items.length && level === 0 && items.every(isTerm)) return definitions(b);
  const pad = ' '.repeat(1 + 2 * level);
  const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
  const out = [];
  items.forEach((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${pad}${isOrdered(b) ? `${start + i}.` : '-'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      if (LIST_TYPES.includes(k.type) && c.depth + level < MAX_DEPTH) {
        out.push(line);
        line = list(k, c, level + 1);
        continue;
      }
      const s = block(k, { ...c, depth: c.depth + level + 1 });
      if (s === '') continue;
      if (!/\n|^[\s<|*[-]/.test(s)) line += `<br>${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return out.filter((l) => l !== '').join('\n').replace(/\n{3,}/g, '\n\n');
}

// A <quote> with the tone's label (and title) in bold first, the content, then the body.
const callout = (b, c) => `<quote>\n${join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n</quote>`;

// The source as written in <src lang="x">, or <example> with no language; a closing tag in it would end
// the block early, so it gets a space before its >.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  const [open, tag] = /^[\w+#.-]{1,40}$/.test(l) ? [`<src lang="${l}">`, 'src'] : ['<example>', 'example'];
  return `${open}\n${src.replace(/<\/(src|example)>/gi, '</$1 >')}\n</${tag}>`;
}

// Muse has no math: a displayed equation is its TeX as an <example>, an inline one in = =.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// <quote> the words, and the source on a line of its own after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return `<quote>\n${join([t, cite ? `— ${esc(oneLine(cite))}` : ''])}\n</quote>`;
}

// [[src][alt]]; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([alt ? `[[${urlEsc(url)}][${linkWords(alt)}]]` : `[[${urlEsc(url)}]]`, cap && effect('*', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('*', caption)]);
}

// head || head, then cell | cell, one row a line, and |+ caption +| last; an empty cell holds a ~~ (a no-break space).
const cell = (x) => oneLine(inline(cellContent(x))) || '~~';
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, sep) => ` ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(sep)}`;
  const cap = esc(oneLine(caption));
  return [...(head.length ? [row(head, ' || ')] : []), ...cells.map((r) => row(r, ' | ')), ...(cap ? [` |+ ${cap} +|`] : [])].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const noteLines = (list) => join(list.map((t, i) => (t ? `[${i + 1}] ${esc(t)}` : '')));
// Another footnote block than the doc's first: its notes as a numbered list.
const footnote = (b, c) => (b === c.notesBlock ? '' : notesOf(b).filter(Boolean).map((t, i) => ` ${i + 1}. ${esc(t)}`).join('\n'));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in = =.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list({ ...b, type: t }, c)])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '----',
};

// A block's Muse, its leading spaces kept (a list's or a table's line opens with one).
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

/* ── directives ── */

const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
function directives(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const authors = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => field(isMap(a) ? a.name : a)).filter(Boolean);
  const lang = field(meta.lang);
  const rows = [['title', field(doc.title)], ['author', authors.join(', ')], ['date', field(meta.date)], ['lang', /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/.test(lang) ? lang : '']];
  return rows.filter(([, v]) => v !== '').map(([k, v]) => `#${k} ${esc(v)}\n`).join('');
}

/**
 * The document as Muse text: the directives, a blank line, then the blocks and the doc's notes as [n]
 * lines at the end. `body: true` leaves the directives out: the text alone, for a writer that reads
 * only the doc's words.
 */
export function toMuse(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  try {
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), notesBlock ? noteLines(notes) : '']);
    const text = out === '' ? '' : `${out}\n`;
    const head = bare || Array.isArray(doc) || !isMap(doc) ? '' : directives(doc);
    return head === '' ? text : `${head}\n${text}`;
  } finally {
    notes = [];
  }
}
