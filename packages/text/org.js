// SPDX-License-Identifier: Apache-2.0
// toOrg: a PortableDoc document as an Emacs Org file. Each field is read as the plain-text writer
// reads it, as toWikitext does, so the word test (writers-keep-words.test.mjs) holds this writer to
// the same words. Org has no escape character; text Org would read as markup (an emphasis marker
// that could open, [[ and ]] links, [fn: notes, {{{ macros, << targets, @@ snippets, \ entities,
// $ math, src_LANG{…} and call_NAME(…) code that Babel runs on export, a line opening with * # | :
// - + 1. or -----) gets a zero-width space that breaks it, never inside a word, as the Org manual
// advises. Runs written side by side are joined with one more where the join would open one.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, indent, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { ORG_POST, orgVerbatim } from './org-import.js';

const ZW = '\u200b';
const MARKERS = '*/_+=~';
// What may stand before an emphasis marker that opens one, as Org reads it.
const PRE = /[\s\-({'"]/;
/** Text as Org shows it as written: a zero-width space before a marker that could open, and inside each other opener. */
function esc(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const [ch, next] = [s[i], s[i + 1]];
    if (MARKERS.includes(ch) && (i === 0 || PRE.test(s[i - 1])) && next !== undefined && !/\s/.test(next)) out += ZW;
    out += ch;
    const opens = (ch === '[' && (next === '[' || s.startsWith('fn:', i + 1))) || (ch === ']' && next === ']') || (ch === '{' && s.startsWith('{{', i + 1));
    if (opens || (ch === '<' && next === '<') || (ch === '@' && next === '@') || ch === '\\' || ch === '$') out += ZW;
  }
  return babel(out);
}
// Org runs src_LANG{…} or [ and call_NAME( or [ at a word's start on export: a zero-width space
// after its first letter keeps it words (one after the _ would only make the space part of LANG,
// and one before the _ could open an underline). Any case, so a reader without case is safe too.
const babel = (s) => s.replace(/(?<![\p{L}\p{N}])(?:(s)(?=rc_)|(c)(?=all_))/giu, `$1$2${ZW}`);
// Openers Org reads across two runs written side by side.
const OPENERS = ['src_', 'call_', '{{{', '[[', ']]', '[fn:', '<<', '@@'];
/**
 * Written runs joined, a zero-width space at a join that would open one of OPENERS. Only the last
 * four characters written are kept to look at, so a long run of joins stays linear.
 */
function glue(parts) {
  const out = [];
  let tail = '';
  for (const part of parts) {
    if (part === '') continue;
    let zw = '';
    if (tail !== '') {
      const k = tail.length;
      const w = (tail + part.slice(0, 5)).toLowerCase();
      if (OPENERS.some((o) => { for (let i = Math.max(0, k - o.length + 1); i < k; i++) if (w.startsWith(o, i)) return true; return false; })) zw = ZW;
    }
    out.push(zw, part);
    tail = (tail + zw + part.slice(-4)).slice(-4);
  }
  return out.join('');
}
/** A line that would open a heading, a comment or keyword, a table, a drawer, a list item or a rule shows as written. */
const atStart = (l) => (/^(?:\*+(?:\s|$)|[#|:]|[-+](?:\s|$)|\d+[.)](?:\s|$)|-{5,})/.test(l) ? `${ZW}${l}` : l);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A paragraph's lines, each guarded at its start, parted by Org's \\ line break.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter((l) => l !== '').join(' \\\\\n');
/**
 * A word mark's words with each marker of its kind that Org would read as the mark's end (after a
 * non-space, or opening the words, and before a space or -.,:;!?'")}[\) given a zero-width space
 * after it, so the mark runs to its own end; fromOrg reads that space away. A zero-width space the
 * words hold there gets one more, so it reads back too. Inline code (~…~, =…=) and a link's
 * [[address] are passed over, written as they are. One pass: a [[ with no ] after it ends the look
 * for links.
 */
function shut(mark, core) {
  const code = orgVerbatim(core);
  let out = '';
  let from = 0;
  let links = true;
  for (let j = 0; j < core.length; j++) {
    if (links && core[j] === '[' && core[j + 1] === '[' && !code[j]) {
      const q = core.indexOf(']', j + 2);
      if (q === -1) links = false;
      else j = q;
      continue;
    }
    if (core[j] !== mark || code[j] || (j > 0 && /\s/.test(core[j - 1]))) continue;
    let k = j + 1;
    while (core[k] === ZW) k++;
    if (k < core.length && ORG_POST.test(core[k])) {
      out += `${core.slice(from, j + 1)}${ZW}`;
      from = j + 1;
    }
  }
  return out + core.slice(from);
}
/** Words between a marker pair: Org wants no space just inside the markers, so the run's own edge spaces go outside. */
function wrap(mark, s) {
  const [lead] = /^\s*/.exec(s);
  const core = s.slice(lead.length).trimEnd();
  const words = mark === '~' || mark === '=' ? core : shut(mark, core);
  return core === '' ? s : `${lead}${mark}${words}${mark}${s.slice(lead.length + core.length)}`;
}
// Inline code as ~code~, =code= when it holds a ~; one holding both is shown as text.
// Org opens a ~ or = only after a space or -({'" and closes it only before a space or -.,;:!?')}["\,
// so code beside a letter is no verbatim and its words are read as text: what would run or
// expand in them (src_, call_, {{{, @@, [[, a \ command) is broken inside the markers too.
const unlive = (s) => babel(s.replace(/\{(?=\{\{)|@(?=@)|\[(?=\[)|\\/g, `$&${ZW}`));
function verbatim(s) {
  const t = s.replace(/\s+/g, ' ');
  const mark = !t.includes('~') ? '~' : !t.includes('=') ? '=' : '';
  return mark && t.trim() !== '' ? wrap(mark, unlive(t)) : esc(t);
}

/* ── links ── */

const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;
// An address as an Org link target: a scheme as is, #id in the doc, a path as file:; [ ] and \ encoded.
function target(url) {
  const t = url.startsWith('#') || ABSOLUTE.test(url) ? url : `file:${url}`;
  return /[[\]\\]/.test(t) ? encodeURI(t) : t;
}
function link(href, words, linked) {
  const url = safeUrl(href);
  if (url === null || linked) return words;
  // A ] ending the words would read as the link's own end.
  return words.trim() === '' ? `[[${target(url)}]]` : `[[${target(url)}][${words}${words.endsWith(']') ? ZW : ''}]]`;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => str((isMap(m) && isMap(m.attrs) ? m.attrs[k] : undefined) ?? (isMap(m) ? m[k] : ''));
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** Prose: a footnote marker [n] the doc's notes hold is an Org [fn:n] marker. */
const prose = (t, c) =>
  glue(t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      return n >= 1 && c.notes[n - 1] ? `[fn:${n}]` : esc(part);
    }));

function leaf(n, c, linked) {
  let t = leafValue(n);
  const f = new Set();
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': f.add('*'); break;
      case 'italic': case 'em': f.add('/'); break;
      case 'underline': f.add('_'); break;
      case 'strike': case 's': case 'strikethrough': f.add('+'); break;
      case 'code': f.add('code'); break;
      case 'link': if (i === firstLink && !linked) url = markAttr(m, 'href'); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = f.has('code') ? verbatim(t) : prose(t, c);
  for (const mark of ['+', '_', '/', '*']) if (f.has(mark)) out = wrap(mark, out);
  return url === undefined ? out : link(url, out, linked);
}

/** Inline content as Org, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return glue(unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return wrap('*', kids());
    case 'em': case 'italic': return wrap('/', kids());
    case 'underline': return wrap('_', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('+', kids());
    case 'code': return verbatim(codeValue(n));
    case 'link': return link(str(n.href), kids(true), linked);
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

// * to ****** by level, an id as its CUSTOM_ID. Words opening with TODO, DONE or [#A], or closing
// with :tags:, are shown as written. Inside a list or a block Org has no heading: the words in bold.
function heading(b, c, fixed) {
  let t = oneLine(inline(body(b), c));
  if (t === '') return '';
  if (c.nested) return atStart(wrap('*', t));
  if (/^(?:TODO|DONE|COMMENT|\[#)/.test(t)) t = `${ZW}${t}`;
  if (/:[\w@#%:]+:$/.test(t)) t = `${t}${ZW}`;
  const id = oneLine(nonblank(b.id));
  return `${'*'.repeat(levelOf(b, fixed))} ${t}${id ? `\n:PROPERTIES:\n:CUSTOM_ID: ${id}\n:END:` : ''}`;
}

// - or 1. an item, [ ] or [X] its box, a start other than 1 as [@n]; nested blocks indented under it.
function list(b, c, ordered = b.ordered === true) {
  const start = ordered && Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const lines = asList(b.items).map((it, i) => {
    const mark = ordered ? `${start + i}.` : '-';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    const cookie = i === 0 && start !== 1 ? `[@${start}] ` : '';
    const words = oneLine(inline(itemContent(it), c)).replace(/^\[(?=[ xX-]\]|@)/, `[${ZW}`);
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1, nested: true }));
    return join([`${mark} ${cookie}${box}${words}`.trimEnd(), ...kids.filter((k) => k !== '').map((k) => indent(k, mark.length + 1))], '\n');
  });
  return lines.join('\n');
}

// Org's own special blocks; another tone takes the nearest.
const KINDS = { note: 'NOTE', info: 'NOTE', tip: 'TIP', success: 'TIP', hint: 'TIP', warning: 'WARNING', warn: 'WARNING', important: 'IMPORTANT', caution: 'CAUTION', danger: 'CAUTION', loss: 'CAUTION', error: 'CAUTION' };
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const kind = Object.hasOwn(KINDS, tone) ? KINDS[tone] : 'NOTE';
  const title = oneLine(nonblank(b.title));
  const inner = join([para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return join([title && `#+CAPTION: ${esc(title)}`, `#+BEGIN_${kind}`, inner, `#+END_${kind}`], '\n');
}

// A line opening with * or #+ (after any indent), or with commas before them, gets one comma more, as Org reads code.
const commaEsc = (src) => src.split('\n').map((l) => l.replace(/^([ \t]*)(,*(?:\*|#\+))/, '$1,$2')).join('\n');
function code(source, lang) {
  const src = source.replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return l ? `#+BEGIN_SRC ${l}\n${commaEsc(src)}\n#+END_SRC` : `#+BEGIN_EXAMPLE\n${commaEsc(src)}\n#+END_EXAMPLE`;
}

// \[…\] displayed, \(…\) inline, on one line: TeX reads a line break in maths as a space, and a line
// of its own in Org could end the paragraph and so the fragment (a heading, a table, a %%( diary sexp,
// a CLOCK: line…), leaving the rest as text that runs. TeX holding its own closer, or a % (a
// comment that a join would make swallow the rest), is kept as LaTeX code.
function math(tex, display) {
  const t = str(tex).trim();
  if (t === '') return '';
  const [open, close] = display ? ['\\[', '\\]'] : ['\\(', '\\)'];
  if (t.includes(close) || (/[\r\n]/.test(t) && t.includes('%'))) return code(t, 'latex');
  return `${open}${t.split(/\r\n?|\n/).map((l) => l.trim()).filter((l) => l !== '').join(' ')}${close}`;
}

// [[file:x.png]] or the web address, with #+CAPTION and #+ATTR_HTML :alt and :width; an unsafe address is its words only.
function image(b, caption = '') {
  const url = safeImageUrl(b.src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return para(esc(join([alt, cap], '\n')));
  const width = /^\d+$/.test(str(b.width).trim()) && Number(str(b.width)) > 0 ? str(b.width).trim() : '';
  // A : opening a word of the alt would open another attribute.
  const attrs = [alt && `:alt ${babel(alt).replace(/(^|\s):/g, `$1${ZW}:`)}`, width && `:width ${width}`].filter(Boolean).join(' ');
  return join([cap && `#+CAPTION: ${esc(cap)}`, attrs && `#+ATTR_HTML: ${attrs}`, `[[${target(url)}]]`], '\n');
}

// | cells |, a |---+---| rule under the head row; a | in a cell is \vert{}.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''), c)).replace(/\|/g, '\\vert{}')).join(' | ')} |`;
  return [...(head.length ? [row(head), `|${Array(n).fill('---').join('+')}|`] : []), ...cells.map(row)].join('\n');
}

// The doc's notes are [fn:n] definitions at its end; another footnote block's notes are shown in place.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  if (b === c.notesBlock) return '';
  return join(own.map((t, i) => (t === '' ? '' : `[${i + 1}] ${esc(t)}`)));
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  return t === '' && !cite ? '' : join(['#+BEGIN_QUOTE', join([t, cite && `— ${esc(oneLine(cite))}`]), '#+END_QUOTE'], '\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as \(…\).
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p.trim())))), (tex) => math(tex, false));
const bold = (s) => (nonblank(s) ? atStart(wrap('*', esc(oneLine(str(s))))) : '');

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language || t.lang)]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation: (b) => math(b.tex, b.display === true),
  expandable: (b, c) => join([bold(b.summary), inPlace(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), inPlace(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', para(wrap('/', esc(oneLine(str(b.caption)))))])),
  table,
  footnote,
  divider: () => '-----',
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

/** Blocks one level below the context's, inside a list or a block. */
function blocks(list, c) {
  const inner = { ...c, depth: c.depth + 1, nested: true };
  return join(asList(list).map((b) => block(b, inner)));
}

/** The blocks of a block written in its place, as a tab's or an expandable's: at the top a heading among them stays a heading. */
function inPlace(list, c) {
  return c.nested ? blocks(list, c) : join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));
}

// A meta value as one line: a string, or a list of strings or of { name }.
const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));

/**
 * The document as an Org file: #+TITLE, #+LANGUAGE, #+AUTHOR and #+DATE from the doc and its
 * meta, then the blocks, then the footnotes as [fn:n] definitions. #+OPTIONS: ^:{} keeps a _ or ^
 * in the text from reading as a subscript or superscript.
 */
export function toOrg(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, nested: false, notes, notesBlock };
  const text = join([...all.map((b) => block(b, c)), ...notes.map((t, i) => (t === '' ? '' : `[fn:${i + 1}] ${esc(t)}`))]);
  const keyword = (k, v) => (v === '' ? '' : `#+${k}: ${v}`);
  const head = join([
    keyword('TITLE', esc(isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '')),
    keyword('LANGUAGE', metaText(meta.lang).replace(/[^\w-]/g, '')),
    keyword('AUTHOR', esc(metaText(meta.author))),
    keyword('DATE', esc(metaText(meta.date))),
    // The doc's own _ and ^, not those of the #+ and :CUSTOM_ID: names written here.
    /[_^]/.test(text.replace(/#\+\w+|:CUSTOM_ID:/g, '')) ? '#+OPTIONS: ^:{}' : '',
  ], '\n');
  const out = join([head, text]);
  return out === '' ? '' : `${out}\n`;
}
