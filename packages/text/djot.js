// SPDX-License-Identifier: Apache-2.0
// toDjot: a PortableDoc document as Djot, the light markup Pandoc and djot.js read. # headings ({#id}
// on the line before when the heading's own id is not its words' anchor), _em_ *strong* `code`
// {=mark=} ^sup^ ~sub~ {-strike-}, [words](url) and ![alt](src), - and 1. lists with [ ] [x] boxes,
// pipe tables with a ^ caption, ``` fences with the language, > quotes, ::: tone divs for callouts,
// [^n] footnotes with their notes at the end, *** dividers and $`tex` / $$`tex` math. Each field is
// read as the plain-text writer reads it, so the word test holds this writer to the same words; a
// block with no Djot form is its plain text as paragraphs. Doc text goes through esc alone, so no
// word of it is read as markup. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutTone } from './callout-tone.js';
import { slug } from './heading-anchors.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// Every character Djot reads as markup gets a backslash, and a : that would open a :symbol:.
const SPECIAL = /[\\_*`[\]{}^~<>|$]|:(?=[\p{L}\p{N}_+-]+:)/gu;
/** Doc text as Djot shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(SPECIAL, '\\$&');
// A line that would open a heading, a list, a div or a definition shows its first mark as written.
const atStart = (l) => l.replace(/^[-#:]|^\+(?=\s|$)|^([0-9]+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)([.)])(?=\s|$)|^\((?=(?:[0-9]+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)\))/, (m, word, mark) => (mark ? `${word}\\${mark}` : `\\${m}`));
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped, a \ ending a line breaking it.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\\\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, n) => s.split('\n').map((l) => (l === '' ? l : ' '.repeat(n) + l)).join('\n');
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect([open, close], s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect(['*', '*'], esc(oneLine(str(s)))) : '');
// Verbatim: one more backtick than the longest run inside, a space inside when it opens or ends with one.
function verbatim(v, lead = '') {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  let longest = 0;
  for (const r of s.match(/`+/g) ?? []) longest = Math.max(longest, r.length);
  const ticks = '`'.repeat(longest + 1);
  const pad = /^`|`$/.test(s) ? ' ' : '';
  return `${lead}${ticks}${pad}${s}${pad}${ticks}`;
}

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()<>\\`]/g, (c) => encodeURIComponent(c));
// [words](url); an address safeUrl refuses is its words alone.
function link(href, words) {
  const url = safeUrl(href);
  if (url === null) return words;
  return words.trim() === '' ? `<${urlEsc(url)}>` : `[${words}](${urlEsc(url)})`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['*', '*'], em: ['_', '_'], u: ['[', ']{.underline}'], sup: ['^', '^'], sub: ['~', '~'], del: ['{-', '-}'], mark: ['{=', '=}'] };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', u: 'u', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub', strike: 'del', s: 'del', strikethrough: 'del', highlight: 'mark', mark: 'mark' };

// Text with each [n] that names one of the doc's notes as a [^n] reference, the rest escaped.
function noted(t, c) {
  let out = '';
  let at = 0;
  for (const m of t.matchAll(/\[([1-9][0-9]*)\]/g)) {
    if (Number(m[1]) > c.notes) continue;
    out += `${esc(t.slice(at, m.index))}[^${m[1]}]`;
    at = m.index + m[0].length;
  }
  return out + esc(t.slice(at));
}

function leaf(n, c, linked) {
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
  let out = code ? verbatim(text) : noted(text, c);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as Djot, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return noted(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return verbatim(codeValue(n));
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
      return run ? inline(run, c, depth + 1, linked) : esc(objectText(n));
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

// A heading's own id goes on the line before it when it is not the anchor its words give.
function heading(b, c) {
  const t = oneLine(inline(body(b), c));
  if (t === '') return '';
  const id = nonblank(b.id);
  const named = /^[\p{L}\p{N}_:.-]+$/u.test(id) && id !== slug(inlineText(body(b))) ? `{#${id}}\n` : '';
  return `${named}${'#'.repeat(levelOf(b))} ${t}`;
}

// - or n. a marker, a box for a checklist; an item's other lines and blocks indented under it.
function list(b, c, ordered = b.ordered === true) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  let loose = false;
  const items = asList(b.items).map((it, i) => {
    const marker = ordered ? `${start + i}.` : '-';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1 })).filter(Boolean);
    if (kids.length) loose = true;
    const text = para(inline(itemContent(it), c));
    return `${marker} ${box}${indent(join([text, ...kids]), marker.length + 1).trimStart()}`.trimEnd();
  });
  return items.join(loose ? '\n\n' : '\n');
}

// A div of colons longer than any callout's inside it (each tells the one around it its length, so no
// text is scanned again): the tone's class, the title in bold, the content, the body.
function callout(b, c) {
  const fences = { max: 2 };
  const inner = join([bold(b.title), para(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], { ...c, fences })]);
  const fence = ':'.repeat(fences.max + 1);
  if (c.fences) c.fences.max = Math.max(c.fences.max, fence.length);
  return `${fence} ${calloutTone(b.tone)}\n${inner}${inner && '\n'}${fence}`;
}

// The source as written in a ``` fence longer than any backtick run at a line's start, its language after.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  let longest = 2;
  for (const r of src.match(/^ *`{3,}/gm) ?? []) longest = Math.max(longest, r.trim().length);
  const fence = '`'.repeat(longest + 1);
  const l = str(lang).trim();
  return `${fence}${/^[\w+#.-]+$/.test(l) ? ` ${l}` : ''}\n${src}\n${fence}`;
}

const inlineMath = (tex) => verbatim(tex, '$');
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : verbatim(tex, b.display === true ? '$$' : '$');
}

const quoteLines = (s) => s.split('\n').map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  return t === '' && !cite ? '' : quoteLines(join([t, cite && `— ${esc(oneLine(cite))}`]));
}

// ![alt](src); with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`![${esc(alt)}](${urlEsc(url)})`, cap && effect(MARKS.em, esc(cap))]);
}

// A table's caption is Djot's ^ line under it; another figure's is in italics under its block.
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  const child = isMap(b.child) ? blocks([b.child], c) : '';
  const piped = isMap(b.child) && b.child.type === 'table' && child.startsWith('|');
  return join([child, caption && (piped ? `^ ${caption}` : effect(MARKS.em, caption))]);
}

// | head | head | over |---|---|, then a row a line; esc escapes a | in a cell.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${oneLine(inline(cellContent(r[j] ?? ''), c))} `).join('|')}|`;
  return [...(head.length ? [row(head), `|${'---|'.repeat(n)}`] : []), ...cells.map(row)].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes as [^n]: definitions at its end; another footnote block's notes as a list in place.
const definitions = (notes) => notes.map((t, i) => `[^${i + 1}]: ${t ? esc(t) : '—'}`).join('\n\n');
const footnote = (b, c) => (b === c.notesBlock ? '' : notesOf(b).filter(Boolean).map((t, i) => `${i + 1}. ${esc(t)}`).join('\n'));

// Another block: its plain text as paragraphs, each equation in it kept as $`tex`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), b.lang),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '***',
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
 * The document as Djot: the title as a bold lead line (a doc whose first block is a heading saying
 * it has none), then the blocks, then the doc's footnotes as [^n]: definitions.
 */
export function toDjot(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? notesOf(notesBlock) : [];
  const c = { depth: 0, notesBlock, notes: notes.length };
  const out = join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), definitions(notes)]);
  return out === '' ? '' : `${out}\n`;
}
