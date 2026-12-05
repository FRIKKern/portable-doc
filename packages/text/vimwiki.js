// SPDX-License-Identifier: Apache-2.0
// toVimwiki: a PortableDoc document as a VimWiki page (default syntax), to browse and edit inside Vim.
// %title, %date and a :tag: line from the doc, then = to ====== headings with matching closers, *bold*
// _italic_ ~~strike~~ ^sup^ ,,sub,, and `code` marks, [[address|words]] links (another doc by its slug,
// a section as [[#anchor]]), {{src|alt}} images, - and 1. lists nested by indent with [ ] and [X]
// boxes, term:: definition, | tables with a |---| line under the head row, {{{lang }}} code, quotes as
// lines indented four spaces, a callout as a quote led by its tone in bold, ---- dividers and the notes
// as a numbered list at the end. Each field is read as the plain-text writer reads it, as toTid does.
// VimWiki has no escape character: doc text goes through one escape, esc, which puts each run VimWiki
// would read as markup in its own verbatim, `run` (or {{{run}}} for a ` or |), so it shows as written.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// Runs VimWiki reads as markup: ` and | (in {{{ }}}), brackets and braces, * and _ beside no letter or
// digit (inside a word they open nothing), ~~, ^, ,, and :: anywhere, and a < that would open a tag.
const MARKUP = /[`|]+|[[\]{}]+|(?<![\p{L}\p{N}])[*_]+|[*_]+(?![\p{L}\p{N}])|~~+|\^+|,,+|::+|<(?=\/?[a-z])/giu;
const verbatim = (m) => (/[`|]/.test(m) ? `{{{${m}}}}` : `\`${m}\``);
// A web address in text stays as written, so VimWiki links it.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|`]+/g;
/** Text as VimWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += t.slice(at, m.index).replace(MARKUP, verbatim) + m[0];
    at = m.index + m[0].length;
  }
  return out + t.slice(at).replace(MARKUP, verbatim);
};
// A line that would open a heading, list, quote, setting or tag line shows its opening as written.
const atStart = (l) => l.replace(/^(?:[-#>%:=]+|\d+[.)])/, (m) => `\`${m}\``);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, by) => s.split('\n').map((l) => (l === '' ? '' : by + l)).join('\n');
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}"<>`]/g, (ch) => encodeURIComponent(ch));
// Words a [[ ]] or {{ }} can hold: no bracket or | (and in {{ }} no brace or `), which would end it early.
const held = (s, ends = /[[\]|]/g) => oneLine(str(s).replace(ends, ' '));
// Another doc beside this one, a relative .json: its path without .json, and any #part.
const DOC = /^(?:\.\/)?([^?#:]+)\.json(#[^\s]*)?$/i;
// [[address|words]]: another doc by its slug, a section of this one as [[#anchor]], an address as is;
// a refused address is its words.
function link(href, label) {
  const words = held(label);
  const doc = DOC.exec(str(href).trim());
  const url = doc ? null : safeUrl(href);
  const to = doc ? `${doc[1]}${doc[2] ?? ''}`.replace(/[|[\]{}`]/g, '').trim() : url === null ? '' : urlEsc(url);
  if (to === '' || to === '#') return esc(words);
  return words === '' || words === to ? `[[${to}]]` : `[[${to}|${esc(words)}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// VimWiki has no underline: underlined words are plain.
const MARKS = { strong: '*', em: '_', s: '~~', sup: '^', sub: ',,', u: '' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const mark = (name, s) => (MARKS[name] ? effect(MARKS[name], s) : s);
// Inline code on one line in ` `, or {{{ }}} when it holds a ` or |; code that also holds }}} is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  if (!/[`|]/.test(s)) return `\`${s}\``;
  return !s.includes('}') && !s.startsWith('{') ? `{{{${s}}}}` : esc(s);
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
  for (const w of wraps) out = mark(w, out);
  return out;
}

/** Inline content as VimWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return mark(MARK_OF[type], kids());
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

function levelOf(b) {
  const n = { h1: 1, h2: 2, h3: 3 }[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
// = words =, the same run closing; an = at either end of the words is shown as written.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/^=+|=+$/g, (m) => `\`${m}\``);
  const run = '='.repeat(levelOf(b));
  return t === '' ? '' : `${run} ${t} ${run}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => asList(it.children).map((k, i) => `${i ? '' : atStart(esc(oneLine(inlineText(itemContent(it)))))}:: ${oneLine(inline(body(k)))}`).join('\n')).join('\n');

// What cannot go on an item's next line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:=|\{\{\{|\||----|[-#>] |\d+\. | {4})/;
// - or 1. an item, two spaces in a level; a checklist's box [ ] or [X]. An item's other blocks follow on
// its next line, one in, when they are one line, else after the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.level === 0 && items.every(isTerm)) return definitions(b);
  const pad = '  '.repeat(c.level);
  const out = [];
  const after = [];
  items.forEach((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    out.push(`${pad}${ordered ? `${i + 1}.` : '-'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd());
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (nested) out.push(s);
      else if (!BLOCKISH.test(s)) out.push(`${pad}  ${s}`);
      else after.push(s);
    }
  });
  return join([out.join('\n'), ...after]);
}

// A quote: the tone's label (and title) in bold, the content, then the body, each line four in.
function callout(b, c) {
  return indent(join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n'), '    ');
}

// {{{lang, the source as written, }}}; a source line VimWiki would read as the closer gets a zero-width
// space before it, as VimWiki has no escape inside a code block.
const ZWSP = String.fromCharCode(0x200b);
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return `{{{${/^[\w+#-]{1,40}$/.test(l) ? l : ''}\n${src.replace(/^[ \t]*\}\}\}[ \t]*$/gm, (m) => ZWSP + m)}\n}}}`;
}

const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// Each line four spaces in, the source on the last after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return indent(join([t, cite ? `— ${esc(oneLine(cite))}` : ''], '\n'), '    ');
}

// {{src|alt}}; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = held(b.alt, /[[\]{}|`]/g);
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([oneLine(str(b.alt)), cap].filter(Boolean).join('\n\n')));
  return join([`{{${urlEsc(url)}${alt && `|${esc(alt)}`}}}`, cap && effect('_', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('_', caption)]);
}

// | cell | cell |, one row a line, a |---| line under the head row; the caption in italics under it.
const cell = (x) => oneLine(inline(cellContent(x))) || ' ';
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ')} |`;
  const rows = [...(head.length ? [row(head), `|${Array(n).fill('---').join('|')}|`] : []), ...cells.map(row)];
  const cap = esc(oneLine(caption));
  return join([rows.join('\n'), cap && effect('_', cap)]);
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `${i + 1}. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ` `.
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
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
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

// A block's text; leading spaces kept, as a quote's lines start four in.
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/* ── header ── */

const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
function header(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const tags = asList(meta.tags).map((t) => field(t).replace(/[:\s]+/g, '-').replace(/^-+|-+$/g, '')).filter(Boolean);
  const title = field(doc.title);
  const date = typeof meta.date === 'string' ? field(meta.date) : '';
  return [title && `%title ${title}`, date && `%date ${date}`, tags.length ? `:${tags.join(':')}:` : ''].filter(Boolean).join('\n');
}

/**
 * The document as a VimWiki page: %title, %date and the tags, a blank line, then the blocks and the
 * doc's footnotes as a numbered list. `body: true` leaves the header out: the text alone, for a writer
 * that reads only the doc's words.
 */
export function toVimwiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, level: 0, notesBlock };
  const out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  const head = bare || !isMap(doc) ? '' : header(doc);
  return join([head, out]) + (head || out ? '\n' : '');
}
