// SPDX-License-Identifier: Apache-2.0
// toVimwiki: a PortableDoc document as a VimWiki page (default syntax), to browse and edit inside Vim.
//   %title, %date, :tag:tag:          the header, from the title, meta.date and meta.tags
//   = h1 = to ====== h6 ======        headings, the same run closing
//   *b* _i_ ~~s~~ `code` ^sup^ ,,sub,,  marks (VimWiki has no underline: its words alone)
//   [[url|words]] [[slug|words]] [[#anchor|words]]  an address, another doc by its name, a part of this one
//   {{src|alt}}                       images
//   - and 1. items, 4 spaces a level  lists; [ ] and [X] boxes; term:: definition for bold terms
//   | a | b |, |---|---|              tables, the separator after the head row
//   {{{lang … }}}                     code
//   four spaces before each line      quotes; a callout is one, its tone's label in bold first
//   ----                              dividers; the notes a numbered list at the end
// Each field is read as the plain-text writer reads it, as toTid does. VimWiki has no escape, so doc
// text goes through one function, esc, that puts each run VimWiki would read as markup in `code`
// (a backtick in {{{ }}}): the characters show as written and never open a mark, link, image or tag.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What opens markup: [[ ]] {{ }} and any brace, < > (an HTML tag), | ^ * _, a run of ~ , or :, and backticks.
const MARKUP = /`+|(?:\[{2,}|\]{2,}|[{}<>|^*_]|~{2,}|,{2,}|:{2,})+/g;
const WORD = /[\p{L}\p{N}]/u;
function escRun(s) {
  return s.replace(MARKUP, (m, at) => {
    // A * or _ between two letters (snake_case) opens nothing.
    if ((m === '*' || m === '_') && WORD.test(s[at - 1] ?? '') && WORD.test(s[at + 1] ?? '')) return m;
    return m[0] === '`' ? `{{{${m}}}}` : `\`${m}\``;
  });
}
// A web address in text stays as written, so VimWiki links it; it ends where VimWiki's would.
const URL_RUN = /(?<![\p{L}\p{N}])https?:\/\/[^\s<>"'[\]{}|`]+/gu;
/** Text as VimWiki shows it as written: the one escape every word of the doc goes through. */
function esc(s) {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
}
// A line that would open a heading, an item, a tag line or a setting shows its first characters as code.
const atStart = (l) => l.replace(/^(?:-+|#+|=+|%|:|\d+[.)])/, '`$&`');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}"<>`]/g, (ch) => encodeURIComponent(ch));
const nameEsc = (s) => s.replace(/[[\]{}|"<>`]/g, '').trim();
// Another doc beside this one, a relative .json: its name, and its #part.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#(.*))?$/i;
// [[target|words]]: another doc by its name, an address as is, #part of this doc. Words a [[ ]] cannot
// hold go before the link, escaped; a refused address is its words.
function link(href, label) {
  const words = oneLine(str(label));
  const doc = DOC.exec(str(href).trim());
  const url = doc ? null : safeUrl(href);
  const to = doc ? nameEsc(doc[1].split('/').pop().replace(/\.json$/i, '')) + (doc[2] ? `#${nameEsc(doc[2])}` : '') : url === null ? '' : urlEsc(url);
  if (to === '' || to === '#') return esc(words);
  if (words === '' || words === to) return `[[${to}]]`;
  if (/[|[\]{}]/.test(words)) return `${esc(words)} [[${to}]]`;
  return `[[${to}|${esc(words)}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '*', em: '_', u: '', s: '~~', sup: '^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code on one line in ` `, or {{{ }}} when it holds a backtick; code holding both is escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return !s.includes('`') ? `\`${s}\`` : !s.includes('}}}') && !s.endsWith('}') ? `{{{${s}}}}` : esc(s);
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
  for (const w of wraps) out = MARKS[w] ? effect(MARKS[w], out) : out;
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
  if (Object.hasOwn(MARK_OF, type)) return MARKS[MARK_OF[type]] ? effect(MARKS[MARK_OF[type]], kids()) : kids();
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
function heading(b) {
  const t = atStart(oneLine(inline(body(b)))).replace(/=+$/, '`$&`');
  const run = '='.repeat(levelOf(b));
  return t === '' ? '' : `${run} ${t} ${run}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const term = (it) => atStart(oneLine(esc(inlineText(itemContent(it))))).replace(/:$/, '`:`');
const definitions = (b) => asList(b.items).map((it) => asList(it.children).map((k, i) => `${i ? '' : term(it)}:: ${oneLine(inline(body(k)))}`).join('\n')).join('\n');

// What cannot sit on an item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:=|\{\{\{|\||----|[-*#] |\d+\. |\s)/;
// One line an item, nested lists 4 spaces in; a checklist's [ ] or [X]. An item's other blocks
// continue its line when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.indent === '' && items.every(isTerm)) return definitions(b);
  const out = [];
  items.forEach((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    const words = oneLine(inline(itemContent(it))).replace(/^\[[ .oOX]\]/, '`$&`');
    let line = `${c.indent}${ordered ? `${i + 1}.` : '-'} ${box}${words}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, indent: nested ? `${c.indent}    ` : '' });
      if (s === '') continue;
      if (nested) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
}

// Four spaces before each line of the words.
const indented = (s) => s.split('\n').filter(Boolean).map((l) => `    ${l}`).join('\n');

// A quote: the tone's label (and title) in bold, then the content; the body follows it.
function callout(b, c) {
  return join([indented(join([bold(calloutLabel(b)), para(inline(body(b)))], '\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
}

// The source as written in {{{lang }}}; source holding a line of }}} would end it early, so it is escaped words.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  if (/^[ \t]*\}\}\}[ \t]*$/m.test(src)) return lines(esc(src));
  const l = str(lang).trim();
  return `{{{${/^[\w+#-]{1,40}$/.test(l) ? l : ''}\n${src}\n}}}`;
}

// A displayed equation is its TeX as a code block, an inline one in ` `.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return indented(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : ''], '\n'));
}

// {{src|alt}}; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const words = oneLine(alt.replace(/[|[\]{}]/g, ' '));
  return join([`{{${urlEsc(url)}${words && `|${esc(words)}`}}}`, cap && effect('_', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('_', caption)]);
}

// | a | b |, a |---| line after the head row; a cell of dashes alone is code, as it would read as that line.
const cell = (x) => {
  const s = atStart(oneLine(inline(cellContent(x))));
  return /^[-:+]+$/.test(s) ? `\`${s}\`` : s;
};
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ')} |`.replace(/ {2}\|/g, ' |');
  return [...(head.length ? [row(head), `|${Array(n).fill('---').join('|')}|`] : []), ...cells.map(row)].join('\n');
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
  table,
  footnote,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // Leading blank lines and trailing space go; a quote's or a nested list's indent stays.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

/* ── header ── */

const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
function header(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const tags = asList(meta.tags).map((t) => field(t).replace(/[:\s]+/g, '-')).filter(Boolean);
  const date = typeof meta.date === 'string' ? field(meta.date) : '';
  return [field(doc.title) && `%title ${field(doc.title)}`, date && `%date ${date}`, tags.length ? `:${tags.join(':')}:` : ''].filter(Boolean).join('\n');
}

/**
 * The document as a VimWiki page: %title, %date and a tag line, then the blocks and the doc's
 * footnotes as a numbered list. `body: true` leaves the header out: the text alone, for a writer that
 * reads only the doc's words.
 */
export function toVimwiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, indent: '', notesBlock };
  const out = join([bare || !isMap(doc) || Array.isArray(doc) ? '' : header(doc), ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}
