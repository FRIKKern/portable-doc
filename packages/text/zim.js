// SPDX-License-Identifier: Apache-2.0
// toZim: a PortableDoc document as a Zim desktop wiki page, the .txt a notebook holds, header and all.
//   Content-Type / Wiki-Format / Creation-Date   the header; Creation-Date from meta.date only, never a clock
//   ====== h1 ====== to == h5 ==                  headings, six = level 1; the title the first level 1
//   **b** //i// __h__ ~~s~~ ''mono'' ^{x} _{x}    strong, em, highlight, strike, code, sup and sub
//   [[https://x|words]]  [[ns:page#part|words]]   a safe link; a doc link (./ns/page.json) as its page name
//   {{./img.png?width=200}}                       an image beside the page, or a web one, with its size
//   * item, 1. item, [ ] and [*] item              lists nested by tab; a checklist's boxes
//   ''' … ''' and {{{code: lang="x" … }}}          code; tables in Zim's pipe form; a quote tab-indented
// A callout is its tone's label in bold on a line, then its content and body. Footnotes are a numbered list
// at the end. Doc text Zim reads as markup is kept text: a run of ** // __ ~~ or '' gets a word joiner
// (U+2060) between its characters, [[ {{ ^{ _{ and an @tag at a word's start are wrapped in ''verbatim'',
// and a line opening a list item or a heading gets a word joiner after its marker. Every address passes
// safeUrl; a path that leaves the doc's folder keeps only its words. Nothing is fetched or read; the same
// doc writes the same bytes.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const J = '\u2060';
// The doc's notes, written as a list at the end, and whether text is in a table cell: set for one call.
let notes = [];
let inCell = false;

// Runs Zim reads as a mark: a doubled mark is split by word joiners, an opener or a tag is ''verbatim''.
// A bare web address is left whole, as the Zim import reads it: its // is no mark.
const RISK = /(?:https?|ftp):\/\/[^\s[\]{}|<>"']+|_+\{|\^\{|\[{2,}|\{{2,}|(?<!\S)@[\p{L}\p{N}_-]+|\*{2,}|\/{2,}|_{2,}|~{2,}|'{2,}/gu;
const split = (m) => [...m].join(J);
// A mark's character ending a run gets a joiner, so it cannot pair with what follows it.
const END = /[*/_~'[{^]$/;
function escRun(s) {
  let covered = false;
  const out = s.replace(RISK, (m, at) => {
    if (/^[*/_~']+$/.test(m)) return split(m);
    if (at + m.length === s.length) covered = true;
    if (/^(?:https?|ftp):/i.test(m)) return m;
    return `''${m}''`;
  });
  const cell = inCell ? out.replace(/[\\|]/g, (c) => `\\${c}`) : out;
  return !covered && END.test(s) ? cell + J : cell;
}
const esc = (s) => escRun(str(s));
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A line Zim would open a list item or a heading with: a joiner after its marker keeps it text.
const LINE_START = /^(?:\*|\d+\.|[a-zA-Z]\.|\[[ *x>]\])(?=[ \t])|^=(?==)/;
const para = (s) => s.split('\n').map((l) => l.trim().replace(LINE_START, (m) => m + J)).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around words: its marks hug them, the spaces around stay outside.
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

// A link's words, which Zim shows as written: one line, no ]] of their own.
const shown = (s) => oneLine(str(s)).split(']]').join('] ]');
const urlEsc = (u) => u.replace(/[\s"<>[\]{}|]/g, (c) => encodeURIComponent(c));
const SEG = '[^/?#:|[\\]{}\\s.+][^/?#:|[\\]{}]*';
const DOC_LINK = new RegExp(`^(?:\\./)?((?:${SEG}/)*)(${SEG})\\.json(?:#([\\w-]+))?$`, 'i');
/** A doc link beside this one (./ns/page.json#part) as its Zim page name, ns:page#part; null for another. */
function pageName(href) {
  const m = DOC_LINK.exec(href);
  return m ? `${[...m[1].split('/').filter(Boolean), m[2]].join(':')}${m[3] ? `#${m[3]}` : ''}` : null;
}
/** [[target|words]]: a web or mail address, a doc link as its page name, a section as #id; else the words. */
function link(href, words) {
  const raw = str(href).trim();
  const url = safeUrl(raw);
  const target = url === null ? null : /^(?:https?|ftp):\/\//i.test(url) ? urlEsc(url) : /^mailto:[^\s@|\]]+@[^\s@|\]?]+$/i.test(url) ? url : pageName(url) ?? (/^#[\w-]+$/.test(url) ? url : null);
  const w = shown(words);
  if (target === null) return esc(words);
  return w === '' ? (target.startsWith('#') ? '' : `[[${target}]]`) : `[[${target}|${w}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**'], em: ['//'], s: ['~~'], mark: ['__'], sup: ['^{', '}'], sub: ['_{', '}'] };
// sup and sub close at the first }, so words holding one stay plain.
const wrapMark = (w, s) => ((w === 'sup' || w === 'sub') && /[}\n]/.test(s) ? s : effect(MARKS[w][0], s, MARKS[w][1]));
// Code on one line, as written; a '' in it split by a joiner, as is a ' ending it.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return `''${s.replace(/'{2,}/g, split)}${s.endsWith("'") ? J : ''}''`;
}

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

/** Inline content as Zim markup, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrapMark('strong', kids());
    case 'em': case 'italic': return wrapMark('em', kids());
    case 'strike': case 's': case 'strikethrough': return wrapMark('s', kids());
    case 'highlight': case 'mark': return wrapMark('mark', kids());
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
// ====== words ======: six = for level 1 down to two for levels 5 and 6; the words as Zim shows them.
function headingLine(words, level) {
  const t = esc(oneLine(words));
  const eq = '='.repeat(Math.max(2, 7 - level));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}
const heading = (b) => headingLine(inlineText(body(b)), levelOf(b));

// One line an item, a tab a level, then * or 1. (a checklist's [ ] or [*]). An item's other blocks
// continue its line when they are one plain line, else follow the list on their own.
const ITEM_LINE = /^\t*(?:\*|\d+\.|\[[ *]\]) /;
function list(b, c, ordered = b.ordered === true) {
  const pad = '\t'.repeat(c.level);
  const out = [];
  asList(b.items).forEach((it, i) => {
    const mark = b.task === true ? (isMap(it) && it.checked === true ? '[*]' : '[ ]') : ordered ? `${i + 1}.` : '*';
    let line = `${pad}${mark} ${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (nested && ITEM_LINE.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!/\n/.test(s) && !/^(?:'''|\{\{|=|\|)/.test(s)) line += ` ${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return tidy(out.join('\n').replace(/\n{3,}/g, '\n\n'));
}

// Zim has no callout: its tone's label (and title) in bold on a line of its own, then its content and body.
function callout(b, c) {
  const kids = isMap(b.slots) ? asList(b.slots.body) : [];
  return join([bold(calloutLabel(b)), para(inline(body(b))), blocks(kids, c)]);
}

// ''' … ''' or, with a language, {{{code: lang="x" … }}}; the other form when the source holds this one's
// closing line, so it cannot close early; its escaped lines when it holds both.
function code(source, lang) {
  const src = str(source).replace(/\n+$/, '').replace(/^\n+/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const holds = (close) => src.split('\n').some((x) => x.trim() === close);
  const object = !holds('}}}') && (/^[a-z0-9][\w+#.-]{0,39}$/.test(l) || holds("'''"));
  if (object) return `{{{code:${/^[a-z0-9][\w+#.-]{0,39}$/.test(l) ? ` lang="${l}"` : ''}\n${src}\n}}}`;
  return holds("'''") ? lines(esc(src)) : `'''\n${src}\n'''`;
}

// Zim has no math: a displayed equation is its TeX as code, an inline one as ''code''.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex, '') : mono(tex);
}

// A quote is its lines, each a tab in, the source after a — on the last.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `\t${l}`).join('\n');
}

// An image beside the page as ./path, a web one as written; nothing that leaves the doc's folder.
const inFolder = (p) => !/^[/\\~]|^[a-z][a-z0-9+.-]*:|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(p);
function imageSrc(src) {
  const url = src === '' ? null : safeImageUrl(src);
  if (url === null) return null;
  if (/^(?:https?|ftp):\/\//i.test(url)) return url.replace(/[\s"<>[\]{}|]/g, (ch) => encodeURIComponent(ch));
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || !inFolder(url) || /[?#]/.test(url)) return null;
  return `./${url.replace(/^\.\//, '').replace(/[\s"<>[\]{}|]/g, (ch) => encodeURIComponent(ch))}`;
}
const size = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
// {{./src?width=N&height=N}}, with a caption in italics under it; an address not kept is its words only.
function image(b, caption = '') {
  const src = imageSrc(str(b.src).trim());
  const cap = oneLine(str(caption));
  if (src === null) return lines(esc([oneLine(str(b.alt)), cap].filter(Boolean).join('\n\n')));
  const opts = [['width', size(b.width)], ['height', size(b.height)]].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`);
  const query = opts.length && !src.includes('?') ? `?${opts.join('&')}` : '';
  return join([`{{${src}${query}}}`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// Zim's pipe table: a head row, a |---| rule, then the rows; a | or \ in a cell escaped by a \.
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
  const rows = head.length ? [head, ...cells] : cells;
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${cell(r[j] ?? '')} |`).join('')}`;
  return [row(rows[0]), `|${'---|'.repeat(n)}`, ...rows.slice(1).map(row)].join('\n');
}

// Every footnote block's notes go to the list at the end of the page.
function footnote(b) {
  for (const note of asList(b.notes)) notes.push(isMap(note) ? oneLine(str(note.text)) : '');
  return '';
}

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
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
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
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/**
 * The document as a Zim wiki page: the header (Creation-Date from meta.date when it has one), a blank line,
 * the title as its level 1 heading (unless the first block is a heading saying it), the blocks, and the
 * doc's footnotes as a numbered list at the end. With header: false, the page's text only, as pasted into a
 * page Zim already holds (the writer registry's form, so the header's words are not read as the doc's).
 */
export function toZim(doc, { header = true } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const whole = isMap(doc) && !Array.isArray(doc);
  const named = whole ? oneLine(nonblank(doc.title)) : '';
  const date = whole && isMap(doc.meta) && typeof doc.meta.date === 'string' ? oneLine(doc.meta.date) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  notes = [];
  inCell = false;
  try {
    const c = { depth: 0, level: 0 };
    const out = all.map((b) => block(b, c));
    const listed = notes.map((t, i) => (t ? `${i + 1}. ${esc(t)}` : '')).filter(Boolean).join('\n');
    const text = join([named && !said ? headingLine(named, 1) : '', ...out, listed]);
    const head = ['Content-Type: text/x-zim-wiki', 'Wiki-Format: zim 0.6', ...(date ? [`Creation-Date: ${date}`] : [])].join('\n');
    const page = text === '' ? '' : `${text}\n`;
    return header ? `${head}\n\n${page}` : page;
  } finally {
    notes = [];
    inCell = false;
  }
}
