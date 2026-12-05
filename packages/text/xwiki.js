// SPDX-License-Identifier: Apache-2.0
// toXWiki: a PortableDoc document as XWiki 2.1 syntax, to paste or import into a page of an XWiki
// space. = to ====== headings with matching closers, ** // __ -- ## ^^ ,, marks, [[words>>url]] links,
// [[words>>slug]] for another doc and [[words>>||anchor="id"]] for a section, [[image:src||alt="alt"]]
// images, * and 1. lists nested by repeat (** 11. *1.), ; term and : definition for a list of bold
// terms, |= head cells and | body cells, {{code language="x"}} blocks, > quotes, a callout as an
// {{info}} {{warning}} {{error}} or {{success}} macro, a contents block as {{toc/}}, ---- dividers and
// the notes as a numbered list at the end. Each field is read as the plain-text writer reads it, as
// toCreole does. Doc text goes through one escape, esc: a ~ before each character XWiki would read as
// markup, so {{ and }} in doc text never open a macro. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// In one pass: what always opens or parts markup (~ \ | [ ] { } < >), a (% or %) of parameters, a run
// of two or more of one mark character (** // __ -- ## ^^ ,, ==), and a * / _ or ^ at either end of a
// run of text, where it could join a mark this writer puts beside it.
const MARKUP = /[~\\|[\]{}<>]|\(%|%\)|([*/_\-#^,=])\1+|^[*/_^]|[*/_^]$/g;
const escRun = (s) => s.replace(MARKUP, (m) => m.replace(/./gs, '~$&'));
// A web address in text stays as written, so the wiki links it; it ends before what would part it.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|~\\*^]+/g;
/** Text as XWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
};
// A line that would open a heading, a list, a term, a quote, a table or a rule shows its first
// character as written. A ** there with no space after it is this writer's bold.
const atStart = (l) => l.replace(/^(?:[=;:>|]|\*+(?=\s)|[*1]*1\.(?=\s)|-{4})/, '~$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped; XWiki breaks at a newline.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');
// A macro or link parameter's value in "", its own " and ~ (and what could close the link) escaped.
const param = (s) => `"${oneLine(str(s)).replace(/[~"[\]{}|]/g, '~$&')}"`;

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}"<>~\\]/g, (ch) => encodeURIComponent(ch));
// Another doc beside this one, a relative .json: its page name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// [[words>>url]] for an address, [[words>>slug]] for another doc, [[words>>||anchor="id"]] for a
// section of this one; an address safeUrl refuses is its words. The words are already escaped.
function link(href, words) {
  const label = words.trim();
  const h = str(href).trim();
  const doc = DOC.exec(h);
  let to;
  if (doc) to = doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[^\p{L}\p{N}._ -]/gu, '').trim().replace(/\./g, '\\.');
  else if (h.startsWith('#')) {
    const id = h.slice(1).replace(/[^\p{L}\p{N}_.:-]/gu, '');
    return id === '' ? label : `[[${label}>>||anchor=${param(id)}]]`;
  } else {
    const url = safeUrl(h);
    to = url === null || url.startsWith('#') ? '' : urlEsc(url);
  }
  if (to === '') return label;
  return label === '' ? `[[${to}]]` : `[[${label}>>${to}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '**', em: '//', u: '__', s: '--', sup: '^^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code on one line in ## ##, its words escaped as any text's are. Code of only spaces is a
// space, so the words beside it stay apart.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  // A lone # at either end would join the ## round it.
  return `##${esc(s).replace(/^#(?!~?#)|(?<![#~])#$/g, '~#')}##`;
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
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as XWiki syntax, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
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

// = Words = to ====== Words ======; a = at either end of the words, which would join the marks, is escaped.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/^=|(?<!~)=$/g, '~=');
  const marks = '='.repeat(levelOf(b));
  return t === '' ? '' : `${marks} ${t} ${marks}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => [`; ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => `: ${oneLine(inline(body(k)))}`)].join('\n')).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:=|\{\{|\||>|----|;|[*1]+\.? )/;
// One line an item: * for each level of a bulleted list, 1 for a numbered one, a numbered item's run
// ending in a dot (* Food, then *1. bread under it); a checklist's box ☐ or ☒. An item's other blocks
// continue its line after a \\ break when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.prefix === '' && items.every(isTerm)) return definitions(b);
  const prefix = `${c.prefix}${ordered ? '1' : '*'}`;
  const marker = ordered ? `${prefix}.` : prefix;
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${marker} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*1]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` \\\\ ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The box macro of a callout's tone: note and tip are info, as are tones with no box of their own.
const MACRO_OF = { warning: 'warning', danger: 'error', success: 'success' };
const macroOf = (tone) => (/^(?:note|tip|info|important)$/i.test(str(tone).trim()) ? 'info' : MACRO_OF[calloutTone(tone)] ?? 'info');
// The tone's label (and title) in bold, the content, then the body, inside the tone's macro.
function callout(b, c) {
  const name = macroOf(b.tone);
  const inner = join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `{{${name}}}\n${inner}\n{{/${name}}}`;
}

// The source as written in {{code}}, with its language. Source holding {{/ could close the macro (or
// one round it) early, as nothing inside it is read: it is written as escaped text instead.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  if (/\{\{\//.test(src)) return src.split('\n').map((l) => atStart(esc(l))).join('\n').trim();
  const l = str(lang).trim();
  return `{{code${/^[\w+#.-]{1,40}$/.test(l) ? ` language="${l}"` : ''}}}\n${src}\n{{/code}}`;
}

// A displayed equation is its TeX as a code block, an inline one in ## ##.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// > before each line of the words, the source on the last after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return [...(t ? t.split('\n') : []), ...(cite ? [`— ${esc(oneLine(cite))}`] : [])].map((l) => `> ${l}`).join('\n');
}

// [[image:src||alt="alt"]]; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`[[image:${urlEsc(url)}${alt && `||alt=${param(alt)}`}]]`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// |=head|=head then |cell|cell, one row a line; an empty cell holds a space, and a cell's own
// opening = is escaped, as XWiki would read it as a head cell.
const cell = (x) => oneLine(inline(cellContent(x))).replace(/^=/, '~=') || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, mark) => Array.from({ length: n }, (_, j) => `${mark}${cell(r[j] ?? '')}`).join('');
  return [...(head.length ? [row(head, '|=')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

// A contents block XWiki fills from the page's headings, {{toc/}}; one that lists its own entries
// keeps them as a list of links to their sections.
function toc(b) {
  const items = asList(b.items).filter((it) => isMap(it) && nonblank(it.text));
  if (!items.length) {
    const depth = Number.isSafeInteger(b.depth) && b.depth >= 1 && b.depth <= 6 ? ` depth="${b.depth}"` : '';
    return `{{toc${depth}${b.numbered === true ? ' numbered="true"' : ''}/}}`;
  }
  const levels = items.map((it) => (Number.isSafeInteger(it.level) && it.level >= 1 && it.level <= 6 ? it.level : 1));
  const top = levels.reduce((m, l) => Math.min(m, l), 6);
  const mark = b.numbered === true ? '1' : '*';
  return items.map((it, i) => {
    const words = esc(oneLine(str(it.text)));
    const to = str(it.anchor).trim();
    return `${mark.repeat(levels[i] - top + 1)}${mark === '1' ? '.' : ''} ${to ? link(`#${to}`, words) : words}`;
  }).join('\n');
}

// The notes as a 1. list, which XWiki numbers itself: an empty note keeps its place with a dash.
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `1. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes are written at its end; another footnote block's notes are written in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ## ##.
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
  toc,
  footnote,
  divider: () => '----',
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

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/**
 * The document as XWiki 2.1 syntax: the title as a bold lead line (a doc whose first block is a
 * heading saying it has none; the page's own title is set in XWiki), then the blocks, then the
 * doc's footnotes as a numbered list.
 */
export function toXWiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, prefix: '', notesBlock };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}
