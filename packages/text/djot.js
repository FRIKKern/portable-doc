// SPDX-License-Identifier: Apache-2.0
// toDjot: a PortableDoc document as Djot, the light markup Pandoc and djot.js read.
//   {#anchor} # to ######        headings, the anchor line only where Djot's own id would differ
//   *b* _i_ `c` {=m=} {-s-} ^sup^ ~sub~  [words](address)  ![alt](src)   marks, links and images
//   - item  1. item  - [x] task  > quote  ***  $`tex` / $$`tex`
//   | a | b |  then  ^ caption    a pipe table, its figure's caption under it
//   ``` lang    ::: Warning       code fences, callouts as divs of their tone
//   [^n] / [^n]: note             footnotes, the notes at the end
// Doc text goes through esc, the one escape: every character Djot reads as markup (_ * ` [ ] { } ^ ~
// < > | $ \) is led by a backslash, and a line start that would open a block (# - + : and a list number)
// too, so no doc text becomes an attribute, a span, raw markup or a block. Every address passes
// safeUrl. Nothing is fetched or read; the same doc writes the same text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel, toneLabel } from './callout-tone.js';
import { anchor } from './heading-anchors.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, codeSpan, fence, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What the doc's [n] markers may name, and the notes a marker named: set for one call.
let notes = [];
let used = new Set();

/**
 * Text as Djot shows it as written: each character Djot reads as markup led by a backslash, a run of
 * hyphens kept from turning into a dash, and a line start that would open a heading, list, definition,
 * div or quote escaped too.
 */
function esc(s) {
  return str(s)
    .replace(/[\\`*_{}[\]<>^~|$]|-(?=-)/g, (c) => `\\${c}`)
    .replace(/^([ \t]*)(?:([#:+-])|(\(?)(\d{1,9}|[a-zA-Z]|[ivxlcdmIVXLCDM]+)([.)])(?=[ \t]|$))/gm, (m, sp, mark, paren, n, dot) =>
      mark ? `${sp}\\${mark}` : paren ? `${sp}\\(${n}${dot}` : `${sp}${n}\\${dot}`);
}
// An attribute's "value": one line, its \ and " escaped.
const quoted = (s) => `"${str(s).replace(/\s+/g, ' ').trim().replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** Text with each [n] after a word that names one of the doc's notes as its marker, [^n]. */
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out += `[^${n}]`;
    } else out += esc(parts[i]);
  }
  return out;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed, a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()<>[\]{}"]/g, (c) => encodeURIComponent(c));
/** [words](address) for a safe address; else the words alone. */
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const w = esc(oneLine(str(words)));
  if (url === null) return w;
  return `[${w || esc(url)}](${urlEsc(url)})`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['*', '*'], em: ['_', '_'], s: ['{-', '-}'], mark: ['{=', '=}'], sup: ['^', '^'], sub: ['~', '~'] };
const wrap = (kind, s) => effect(MARKS[kind][0], s, MARKS[kind][1]);
// Code on one line; code of only spaces a space, so the words around it stay apart.
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : codeSpan(oneLine(str(v))));

function leaf(n, linked) {
  let words = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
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
      case 'wikilink': words = markAttr(m, 'alias') || words; break;
      case 'blockref': words = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': words = `#${markAttr(m, 'name')}`; break;
      case 'valueref': words = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = href !== undefined ? link(href, words) : code ? mono(words) : text(words);
  for (const w of wraps) out = wrap(w, out);
  return out;
}

/** Inline content as Djot, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrap('strong', kids());
    case 'em': case 'italic': return wrap('em', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('s', kids());
    case 'underline': return kids();
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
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
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));

// The id Djot gives a heading itself: its words, a few punctuation marks out, each space run a dash, -1, -2 for a repeat.
function djotId(c, words) {
  const base = words.replace(/[\][~!@#$%^&*(){}`,.<>\\|=+/?]/g, '').trim().replace(/\s+/g, '-') || 's';
  let out = base;
  for (let n = 1; c.djotIds.has(out); n++) out = `${base}-${n}`;
  c.djotIds.add(out);
  return out;
}
// # words, under a {#anchor} line when the doc's anchor (packages/cli/anchors.js's rule) is not the one Djot gives.
function headingLine(words, plain, level, id, c) {
  const want = anchor(c.anchors, id, plain);
  if (words === '') return '';
  const own = djotId(c, plain);
  const line = `${'#'.repeat(level)} ${words}`;
  return want !== own && /^[\p{L}\p{N}_:.-]+$/u.test(want) ? `{#${want}}\n${line}` : line;
}
const heading = (b, c) => headingLine(oneLine(inline(body(b))), oneLine(inlineText(body(b))), levelOf(b), b.id, c);

// - or 1. an item (a checklist's - [ ] or - [x]); a nested list or an item's other block under it at its words' column, after a blank line.
function list(b, c, ordered) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  let loose = false;
  const items = asList(b.items).map((it, k) => {
    const mark = ordered ? `${start + k}. ` : '- ';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const pad = (s) => s.split('\n').map((l) => (l === '' ? l : ' '.repeat(mark.length) + l)).join('\n');
    let out = `${mark}${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const kid of listChildren(it)) {
      const s = block(kid, c);
      if (s === '') continue;
      out += `\n\n${pad(s)}`;
      loose = true;
    }
    return out;
  });
  return join(items, loose ? '\n\n' : '\n');
}

// A ::: div whose class is the tone's label (Warning, Info, …; longer than any div fence inside), the label
// in bold leading it (with the title), then its content and body.
function callout(b, c) {
  const inner = join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  const longest = Math.max(2, ...(inner.match(/^[ \t]*:{3,}/gm) ?? []).map((f) => f.trim().length));
  const f = ':'.repeat(longest + 1);
  return `${f} ${toneLabel(b.tone)}\n${inner}\n${f}`;
}

// ``` fences longer than any backtick run inside, with the language, a {title="…"} line over them when titled.
function code(source, lang, title = '') {
  const src = str(source).replace(/^\n+/, '');
  if (src.trim() === '') return '';
  return join([nonblank(title) ? `{title=${quoted(title)}}` : '', fence(src, lang)], '\n');
}

// $`tex` inline, $$`tex` displayed, alone in its paragraph.
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : `${b.display === true ? '$$' : '$'}${codeSpan(oneLine(tex))}`;
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `> ${l}`).join('\n');
}

// ![alt](src), its caption an emphasised line under it; an unsafe address is its words alone.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  return join([url === null ? para(esc(alt)) : `![${esc(alt)}](${urlEsc(url)})`, cap && wrap('em', esc(cap))]);
}

// | a | b | rows, the head over a |---| rule, a ^ caption line under it.
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${oneLine(inline(cellContent(r[j] ?? '')))} |`).join('')}`;
  const rule = `|${'---|'.repeat(n)}`;
  const rows = [row(head), rule, ...cells.map(row)].join('\n');
  return join([rows, nonblank(caption) && `^ ${esc(oneLine(caption))}`]);
}

function figure(b, c) {
  const k = b.child;
  const cap = str(b.caption);
  if (isMap(k) && k.type === 'image') return image(k, cap);
  if (isMap(k) && k.type === 'table' && tableParts(k)) return table(k, c, cap);
  return join([isMap(k) ? blocks([k], c) : '', nonblank(cap) && wrap('em', esc(oneLine(cap)))]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// Notes no marker names, and another footnote block's, are numbered lines where the block stands.
const numbered = (list) => list.map((t, i) => (t === '' ? '' : `${i + 1}\\. ${esc(t)}`)).filter(Boolean).join('\n\n');
const footnote = (b, c) => numbered(b === c.notesBlock ? notes.map((t, i) => (used.has(i + 1) ? '' : t)) : notesOf(b));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in $`code`.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p)))), (tex) => `$${codeSpan(tex)}`);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang'), b.filename),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang, t.label) || bold(t.label))),
  diff: (b) => code(str(b.diff), 'diff', [str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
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
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, { ...c, depth: c.depth + 1 }));
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, c)));

/**
 * The document as Djot: the title as its level 1 heading (unless the first block is a heading saying
 * it), then the blocks. Each [n] after a word that names one of the doc's notes is its marker [^n],
 * and the notes markers name are [^n]: lines at the end.
 */
export function toDjot(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock, anchors: new Set(), djotIds: new Set() };
    // The title is no heading of the doc's outline, so it takes no anchor from it.
    const title = named && !said ? `# ${esc(named)}` : '';
    if (title) djotId(c, named);
    const out = all.map((b) => (b === notesBlock ? null : block(b, c)));
    const at = all.indexOf(notesBlock);
    if (at >= 0) out[at] = block(notesBlock, c);
    const defs = notes.map((t, i) => (used.has(i + 1) && t !== '' ? `[^${i + 1}]: ${esc(t)}` : '')).filter(Boolean).join('\n\n');
    const written = join([title, ...out, defs]);
    return written === '' ? '' : `${written}\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}
