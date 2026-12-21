// SPDX-License-Identifier: Apache-2.0
// toPandocJson: a PortableDoc document as Pandoc's JSON document tree (pandoc-api-version 1.23), for
// `pandoc -f json` to turn into Word, LaTeX, EPUB or any Pandoc output. Meta title, author, date, lang,
// description and keywords; Header with the heading's anchor as its id; Para of Str and Space with Emph,
// Strong, Underline, Strikeout, Superscript, Subscript, Code, Link, Image and Math; each [n] after a word
// that names one of the doc's notes a Note in its place; BulletList, OrderedList and DefinitionList;
// BlockQuote; CodeBlock with the language as its class; Table in the 1.23 shape; Figure for a captioned
// image; a callout a Div with its tone as the class and a title attribute; HorizontalRule. A block with no
// such form is its plain text as Para. The tree is built as objects and serialised once by esc
// (JSON.stringify), so no text of the doc can leave its string. Nothing is run, fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutTone, toneLabel } from './callout-tone.js';
import { fieldOf } from './read-aliases.js';
import { anchor } from './heading-anchors.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/** The one escape: the whole tree as JSON, each string of the doc a JSON string. */
const esc = (tree) => JSON.stringify(tree);

const node = (t, c) => (c === undefined ? { t } : { t, c });
const attr = (id = '', classes = [], pairs = []) => [id, classes, pairs];
const SPACE = node('Space');
const isGap = (n) => n.t === 'Space' || n.t === 'SoftBreak';
/** Inlines with no gap at either end and no two gaps side by side. */
function clean(list) {
  const out = [];
  for (const n of list) if (!isGap(n) || (out.length && !isGap(out.at(-1)))) out.push(n);
  while (out.length && isGap(out.at(-1))) out.pop();
  return out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();

// The doc's notes, and those a marker has placed, while one doc is written.
let notes = [];
let used = new Set();
// Set while one doc is written with { runs: true }: each run of words between line ends is one Str.
let runs = false;
// The too-deep notice is one Str, never split at its spaces.
const NOTICE = new RegExp(`(${TOO_DEEP})`);
const GAPS = /([ \t\r\n]+)/;
const LINE_ENDS = /([\r\n][ \t\r\n]*)/;
const isBlank = (ch) => ch === ' ' || ch === '\t';
/** A run between line ends onto `out` as one Str, the spaces at either end of it a Space. */
function run(w, out) {
  let a = 0;
  let b = w.length;
  while (a < b && isBlank(w[a])) a++;
  while (b > a && isBlank(w[b - 1])) b--;
  if (a > 0) out.push(SPACE);
  if (b > a) out.push(node('Str', w.slice(a, b)));
  if (b < w.length && b > a) out.push(SPACE);
}

/** Text as Str and Space (a line end a SoftBreak); each [n] after a word that names a note, the Note. */
function words(s, marked = true) {
  const out = [];
  const parts = str(s).split(/(\[\d+\])/);
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (marked && n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out.push(node('Note', [node('Para', clean(words(notes[n - 1], false)))]));
      continue;
    }
    for (const seg of parts[i].split(NOTICE)) {
      if (seg === TOO_DEEP) out.push(node('Str', TOO_DEEP));
      else for (const w of seg.split(runs ? LINE_ENDS : GAPS)) {
        if (w === '') continue;
        if (/^[ \t\r\n]+$/.test(w)) {
          // A run's last spaces before a line end are the line end.
          if (/[\r\n]/.test(w) && out.at(-1) === SPACE) out.pop();
          out.push(/[\r\n]/.test(w) ? node('SoftBreak') : SPACE);
        }
        else if (runs) run(w, out);
        else out.push(node('Str', w));
      }
    }
  }
  return out;
}

/* ── inline ── */

const MARKS = { strong: 'Strong', em: 'Emph', u: 'Underline', s: 'Strikeout', sup: 'Superscript', sub: 'Subscript' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', u: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Inline code's words as written, its spaces kept, as Pandoc's Code holds them and import reads them back: each line
// end only is a space, as Pandoc reads one in a code span.
const code = (v) => node('Code', [attr(), str(v).replace(/\r\n?|\n/g, ' ')]);
/** A link to a safe address, else its words alone. */
function link(href, inlines) {
  const url = safeUrl(href);
  return url === null ? inlines : [node('Link', [attr(), inlines.length ? inlines : [node('Str', url)], [url, '']])];
}

function leaf(n, linked) {
  let text = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARKS[MARK_OF[name]]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = isCode ? (text === '' ? [] : [code(text)]) : words(text);
  for (const w of wraps) out = out.length ? [node(w, out)] : out;
  return url !== undefined ? link(url, out) : out;
}

/** Inline content as Pandoc inlines, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return [node('Str', TOO_DEEP)];
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(nodes);
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inline(n, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return [node(MARKS[MARK_OF[type]], kids())];
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return codeValue(n) === '' ? [] : [code(codeValue(n))];
    case 'link': return linked ? kids() : link(str(n.href), inline(asList(n.children), depth + 1, true));
    case 'hardBreak': case 'break': return [node('LineBreak')];
    case 'wikilink': return words((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return words(`^${str(n.anchor)}`);
    case 'tag': return words(`#${str(n.name)}`);
    case 'chip': return words([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return words(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : words(objectText(n));
    }
  }
}

const para = (inlines, t = 'Para') => (clean(inlines).length ? [node(t, clean(inlines))] : []);

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function heading(b, c) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  const content = clean(inline(body(b)));
  if (!content.length) return [];
  return [node('Header', [Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2, attr(anchor(c.seen, b.id, inlineText(body(b)))), content])];
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// An item's line as Plain (a checklist's ☐ or ☒ first), then its other blocks one level down.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return [];
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return [node('DefinitionList', items.map((it) => [clean(words(inlineText(itemContent(it)))), it.children.map((k) => para(inline(body(k))))]))];
  }
  const kept = items.map((it) => {
    const box = b.task === true ? [node('Str', isMap(it) && it.checked === true ? '☒' : '☐'), SPACE] : [];
    return [...para([...box, ...inline(itemContent(it))], 'Plain'), ...listChildren(it).flatMap((k) => block(k, { ...c, depth: c.depth + 1 }))];
  });
  const start = Number.isSafeInteger(b.start) ? b.start : 1;
  return [ordered ? node('OrderedList', [[start, node('Decimal'), node('Period')], kept]) : node('BulletList', kept)];
}

// A Div with the tone as its class and its label (and title) as the title attribute: the content, then the body.
function callout(b, c) {
  const title = oneLine(b.title) || toneLabel(b.tone);
  return [node('Div', [attr('', [calloutTone(b.tone)], [['title', title]]), [...para(inline(body(b))), ...blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]])];
}

/**
 * `s` without its trailing line ends, as `s.replace(/\n+$/, '')` gives it, by a walk back from the end:
 * that regex tried each line end of a long run in the middle of the source again, a square on a hostile one.
 */
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

function codeBlock(source, lang = '') {
  const src = dropTrailingBreaks(str(source));
  if (src.trim() === '') return [];
  const l = str(lang).trim();
  return [node('CodeBlock', [attr('', /^[\w+#.-]{1,40}$/.test(l) ? [l] : []), src])];
}

const math = (tex, display) => node('Math', [node(display ? 'DisplayMath' : 'InlineMath'), tex]);
const equation = (b) => (str(b.tex).trim() === '' ? [] : [node('Para', [math(str(b.tex).trim(), b.display === true)])]);

// The words in a BlockQuote, the source a — line under them.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const inner = [...para(inline(body(b))), ...(cite ? para([node('Str', '—'), SPACE, ...words(oneLine(cite))]) : [])];
  return inner.length ? [node('BlockQuote', inner)] : [];
}

/** An image to a safe address, else its alt words. */
function imageInline(b) {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = clean(words(oneLine(b.alt)));
  return url === null ? alt : [node('Image', [attr(), alt, [url, '']])];
}
const caption = (s) => [null, para(words(oneLine(s)), 'Plain')];
function figure(b, c) {
  const cap = oneLine(b.caption);
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, cap);
  const inner = isMap(b.child) && b.child.type === 'image' ? para(imageInline(b.child), 'Plain') : isMap(b.child) ? blocks([b.child], c) : [];
  return inner.length || cap ? [node('Figure', [attr(), caption(cap), inner])] : [];
}

const NO_ATTR = attr();
const cell = (x) => [NO_ATTR, node('AlignDefault'), 1, 1, para(inline(cellContent(x)), 'Plain')];
function table(b, cap = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return [];
  const row = (r) => [NO_ATTR, Array.from({ length: n }, (_, j) => cell(r[j] ?? ''))];
  const specs = Array.from({ length: n }, () => [node('AlignDefault'), node('ColWidthDefault')]);
  return [node('Table', [attr(), caption(cap), specs, [NO_ATTR, head.length ? [row(head)] : []], [[NO_ATTR, 0, [], cells.map(row)]], [NO_ATTR, []]])];
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
/** Notes no marker placed, each a paragraph led by its [n]. */
const noteParas = (list, placed) => list.flatMap((t, i) => (t === '' || placed(i + 1) ? [] : para(words(`[${i + 1}] ${t}`, false))));
const footnote = (b, c) => (b === c.notesBlock ? [] : noteParas(notesOf(b), () => false));

// Another block: its plain text as paragraphs, each equation in it kept as inline math.
function fallback(b) {
  const found = [];
  const text = heldText(b, (t) => t, (tex) => `\uE010${found.push(tex) - 1}\uE011`);
  return text.split(/\n[ \t]*\n\s*/).flatMap((p) => para(p.split(/\uE010(\d+)\uE011/).flatMap((s, i) => (i % 2 ? [math(found[Number(s)], false)] : words(s)))));
}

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
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  diff: (b) => [...para(words([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), ...codeBlock(str(b.diff), 'diff')],
  equation,
  image: (b) => para(imageInline(b)),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => [node('HorizontalRule')],
};

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return [node('Para', [node('Str', TOO_DEEP)])];
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
  } catch {
    return [];
  }
}

const blocks = (list, c) => asList(list).flatMap((b) => block(b, { ...c, depth: c.depth + 1 }));

/* ── meta ── */

const metaInlines = (v) => {
  const inl = clean(words(oneLine(isMap(v) ? v.name : v), false));
  return inl.length ? node('MetaInlines', inl) : null;
};
// A list as written; a keywords string is split at its commas, a name never is.
const metaList = (v, split = false) => {
  const list = (Array.isArray(v) ? v : split && typeof v === 'string' ? v.split(',') : [v]).map(metaInlines).filter(Boolean);
  return list.length ? node('MetaList', list) : null;
};
function metaOf(doc) {
  if (!isMap(doc)) return {};
  const meta = isMap(doc.meta) ? doc.meta : {};
  const fields = [
    ['title', metaInlines(doc.title)],
    ['author', metaList(meta.author ?? meta.authors)],
    ['date', metaInlines(meta.date)],
    ['lang', metaInlines(meta.lang)],
    ['description', metaInlines(meta.description)],
    ['keywords', metaList(meta.keywords, true)],
  ];
  return Object.fromEntries(fields.filter(([, v]) => v !== null));
}

/**
 * The document as Pandoc's JSON: `{"pandoc-api-version":[1,23,1],"meta":…,"blocks":[…]}` on one line.
 * The doc's footnote block is where the notes no marker placed stand, each a paragraph led by its [n].
 * `runs: true` keeps each run of words between line ends one Str, spaces in it, as pandoc -f json also
 * reads: the writer registry's form, whose tests read a word run from the output as written.
 */
export function toPandocJson(doc, { runs: wholeRuns = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  runs = wholeRuns === true;
  try {
    const c = { depth: 0, notesBlock, seen: new Set() };
    const out = all.map((b) => block(b, c));
    const at = all.indexOf(notesBlock);
    if (at >= 0) out[at] = noteParas(notes, (n) => used.has(n));
    return `${esc({ 'pandoc-api-version': [1, 23, 1], meta: metaOf(Array.isArray(doc) ? {} : doc), blocks: out.flat() })}\n`;
  } finally {
    notes = [];
    used = new Set();
    runs = false;
  }
}
