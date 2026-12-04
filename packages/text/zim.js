// SPDX-License-Identifier: Apache-2.0
// toZim: a PortableDoc document as a Zim desktop wiki page, the .txt file a Zim notebook keeps for it.
//   Content-Type, Wiki-Format: zim 0.6     the header; Creation-Date only from the doc's meta.date (no clock)
//   ====== h1 ====== to == h5 ==           headings, six = level 1, a level 6 as 5
//   **b** //i// __mark__ ~~s~~ ''code''    strong, em, highlight, strike and code; ^{sup} and _{sub}
//   [[https://x|words]]  [[ns:page|w]]     a safe link; a doc link (./ns/page.json) as its page, : between parts
//   {{./img.png?width=200}}                an image: a relative path in the doc's folder, or a safe web address
//   * item, 1. item, [ ] and [*] item      lists and checklists, nested by tab
//   ''' … ''' or {{{code: lang="py" … }}}  code; the code object when it has a language
//   | a | b | over |---|---|               tables
// A callout is its tone's label in bold, then its words; a quote its lines led by a tab; the doc's footnotes a
// numbered list at the end. Doc text Zim reads as markup stays text: a zero-width space parts each pair Zim
// reads (** // __ ~~ '' [[ {{ ^{ _{), and an @ that would tag, or a line's leading = or list marker, is in
// ''verbatim''. Every address passes safeUrl. Nothing is fetched or read; the same doc writes the same bytes.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ZWSP = String.fromCharCode(0x200b);
// Whether text is in a table cell, where a | would end the cell: set for one call.
let inCell = false;

/* ── text ── */

const PAIRS = new Set(['**', '//', '__', '~~', "''", '[[', '{{', '^{', '_{']);
const PAIR = /\*(?=\*)|\/(?=\/)|~(?=~)|'(?=')|\[(?=\[)|\{(?=\{)|_(?=[_{])|\^(?=\{)/g;
const TAG = /(?<!\S)@(?=[\p{L}\p{N}_-])/gu;
// The web addresses Zim links in text by itself, as the Zim import finds them: kept as written.
const URL_RUN = /(?:https?|ftp):\/\/[^\s[\]{}|<>"']+/g;
/** a then b, a zero-width space between them where the two would meet as a pair Zim reads. */
const glue = (a, b) => (a !== '' && b !== '' && PAIRS.has(a.at(-1) + b[0]) ? `${a}${ZWSP}${b}` : a + b);
const cat = (parts) => parts.reduce(glue, '');
function escPlain(s) {
  const t = s.replace(PAIR, (m) => m + ZWSP).replace(TAG, "''@''");
  return inCell ? t.replace(/\|/g, '\\|') : t;
}
/** Text as Zim shows it as written. */
function esc(s) {
  const t = str(s);
  const parts = [];
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    parts.push(escPlain(t.slice(at, m.index)), m[0]);
    at = m.index + m[0].length;
  }
  parts.push(escPlain(t.slice(at)));
  return cat(parts);
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
// What a line may not open with as text: a heading's =, a list marker or a checkbox.
const LINE_START = /^(?:=+|(?:\*|\d+\.|[a-zA-Z]\.|\[[ *x>]\])(?=[ \t]))/;
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.replace(LINE_START, (m) => `''${m}''`)).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark round words, hugging them; none when the words hold its closer, which would end it early.
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '' || core.includes(close)) return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${cat([open, core, close])}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');
// Code on one line as ''verbatim'': a ' at either end, and between two, kept apart from the quotes round it.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return `''${s.replace(/'(?=')/g, `'${ZWSP}`).replace(/^'/, `${ZWSP}'`).replace(/'$/, `'${ZWSP}`)}''`;
}

/* ── inline ── */

const shown = (s) => oneLine(str(s)).split(']]').join('] ]');
const urlEsc = (u) => u.replace(/[\s"<>[\]{}|]/g, (c) => encodeURIComponent(c));
// A path inside the doc's folder: no .. step, no scheme, not led by / or ~.
const inFolder = (p) => p !== '' && !/^[/\\~]|^[a-z][a-z0-9+.-]*:|(?:^|[/\\])\.\.(?:[/\\]|$)|[\x00-\x1f\x7f]/i.test(p);
const DOC = /^(?:\.\/)?((?:[^/?#:|[\]{}\s+][^/?#:|[\]{}\s]*\/)*)([^/?#:|[\]{}\s+][^/?#:|[\]{}\s]*)\.json(?:#([\w-]+))?$/i;
/** Where a link points in Zim: a web or mail address, #part, a doc's page (guide:setup#part), a file; else null. */
function target(href) {
  const url = safeUrl(str(href).trim());
  if (url === null) return null;
  if (/^(?:https?|ftp):\/\//i.test(url)) return urlEsc(url);
  if (/^mailto:[^\s|[\]]+$/i.test(url) || /^#[\w-]+$/.test(url)) return url;
  const m = DOC.exec(url);
  if (m) {
    const parts = [...m[1].split('/').filter(Boolean), m[2]];
    return parts.some((p) => p === '.' || p === '..') ? null : `${parts.join(':')}${m[3] ? `#${m[3]}` : ''}`;
  }
  return inFolder(url) && !/[\s|?#[\]{}]/.test(url) ? (url.startsWith('./') ? url : `./${url}`) : null;
}
function link(href, words) {
  const to = target(href);
  if (to === null) return esc(words);
  const w = shown(words);
  return w === '' || w === to ? `[[${to}]]` : `[[${to}|${w}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**', '**'], em: ['//', '//'], s: ['~~', '~~'], mark: ['__', '__'], sup: ['^{', '}'], sub: ['_{', '}'] };
const wrapMark = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'highlight': case 'mark': wraps.push('mark'); break;
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) href = markAttr(m, 'href'); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = href !== undefined ? link(href, text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = wrapMark(w, out);
  return out;
}

/** Inline content as Zim, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return cat(unwrap(nodes).map((n) => inline(n, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrapMark('strong', kids());
    case 'em': case 'italic': return wrapMark('em', kids());
    case 'strike': case 's': case 'strikethrough': return wrapMark('s', kids());
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
// ====== words ======, a = at either end of the words in ''verbatim'' so it stays a word.
function headingLine(words, level) {
  const t = oneLine(words).replace(/^=+|=+$/g, (m) => `''${m}''`);
  const eq = '='.repeat(Math.max(2, 7 - level));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}
const heading = (b) => headingLine(esc(inlineText(body(b))), levelOf(b));

// One line an item, a tab a level: * or 1., a checklist's [ ] or [*]. An item's other blocks continue its line
// when they are one plain line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const pad = '\t'.repeat(c.level);
  const out = [];
  asList(b.items).forEach((it, i) => {
    const marker = b.task === true ? (isMap(it) && it.checked === true ? '[*]' : '[ ]') : ordered ? `${i + 1}.` : '*';
    let line = `${pad}${marker} ${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (nested && /^\t*(?:\*|\d+\.|\[[ *]\]) /.test(s)) {
        out.push(line);
        line = s;
      } else if (!/\n|^(?:=|\||\{\{|\t|'''|\{\{\{)/.test(s)) line += ` ${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return tidy(out.filter((l) => l !== '').join('\n').replace(/\n{3,}/g, '\n\n'));
}

// Zim has no callout: its tone's label (and title) in bold, then its words and its body's blocks.
const callout = (b, c) => join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// ''' code ''' with the source as written; Zim's {{{code: lang="…" object when it has a language or a line
// of it is '''; its lines as text when it holds both closers.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '').replace(/^\n+/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const named = /^[a-z0-9][\w+#.-]*$/.test(l);
  const has = (close) => src.split('\n').some((line) => line.trim() === close);
  if (!has('}}}') && (named || has("'''"))) return `{{{code:${named ? ` lang="${l}"` : ''}\n${src}\n}}}`;
  return has("'''") ? lines(esc(src)) : `'''\n${src}\n'''`;
}

// A quote: its lines each led by a tab, the source after a — on the last.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `\t${l}`).join('\n');
}

// {{./path?width=N}}, a caption in italics under it. An address Zim cannot hold there (a ? starts its options),
// or a path outside the doc's folder, is text after the alt; an unsafe one is left out.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const web = url !== null && /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
  const cap = oneLine(str(caption));
  if (url === null || /[?|{}\n]/.test(url) || (web ? /\s/.test(url) : !inFolder(url))) return lines(esc([oneLine(str(b.alt)), url ?? '', cap].filter(Boolean).join('\n\n')));
  const width = Number.isSafeInteger(b.width) && b.width > 0 ? `?width=${b.width}` : '';
  return join([`{{${web || url.startsWith('./') ? url : `./${url}`}${width}}}`, cap && effect('//', esc(cap))]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// | head | head | over |---|---|, then | cell | cell |; a | in a cell's text as \|. Zim's table needs its head row.
function cell(x) {
  inCell = true;
  try {
    return oneLine(inline(cellContent(x)));
  } finally {
    inCell = false;
  }
}
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${cell(r[j] ?? '')} |`).join('')}`;
  return [row(head), `|${'---|'.repeat(n)}`, ...cells.map(row)].join('\n');
}

// A footnote block's notes as a numbered list.
const noteList = (b) => asList(b.notes).map((note, i) => (isMap(note) && nonblank(note.text) ? `${i + 1}. ${esc(oneLine(str(note.text)))}` : '')).filter(Boolean).join('\n');

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ''code''.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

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
  // Zim has no math: a displayed equation is its TeX as code, an inline one as ''code''.
  equation: (b) => (nonblank(b.tex) === '' ? '' : b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim())),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote: (b, c) => (b === c.notesBlock ? '' : noteList(b)),
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (all, c) => join(asList(all).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/**
 * The document as a Zim wiki page: the header, the title as its level 1 heading (unless the first block is a
 * heading saying it), the blocks, then the notes of the doc's footnote block as a numbered list.
 */
export function toZim(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const whole = isMap(doc) && !Array.isArray(doc);
  const named = whole ? oneLine(nonblank(doc.title)) : '';
  const date = whole && isMap(doc.meta) ? oneLine(nonblank(doc.meta.date)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  inCell = false;
  try {
    const c = { depth: 0, level: 0, notesBlock };
    const text = join([named && !said ? headingLine(esc(named), 1) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesBlock) : '']);
    const head = join(['Content-Type: text/x-zim-wiki', 'Wiki-Format: zim 0.6', date && `Creation-Date: ${date}`], '\n');
    return text === '' ? `${head}\n` : `${head}\n\n${text}\n`;
  } finally {
    inCell = false;
  }
}
