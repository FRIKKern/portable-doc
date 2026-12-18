// SPDX-License-Identifier: Apache-2.0
// toRtf: a PortableDoc document as Rich Text Format, which WordPad, TextEdit, Word, Pages and
// LibreOffice open with no zip and no Office. The header holds a font table (a serif, a sans and a
// monospace), a colour table and a stylesheet of Normal, heading 1 to 6 (each with its
// \outlinelevel, so a word processor shows an outline), Quote and Code; {\info} holds the doc's
// title, author and date, and no clock, so the same doc gives the same bytes. Marks are \b \i \ul
// \strike and \f2 for code; a link to a safe address is a HYPERLINK field; lists are \pntext
// markers with \li indents by depth; tables are \trowd rows with \cellx widths and a bold head row;
// a footnote is \chftn with its {\footnote}. Any other block is its plain text (toPlainText). Every
// character of the doc's text is escaped: \ { and } with a backslash, a code point past 127 as \uN?
// (UTF-16, a surrogate pair as two), so no text opens a control word or a group. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const SPECIAL = /[\\{}\x00-\x1f\x7f-\uffff]/g;
/** Text as RTF: \ { } escaped, a line end a \line, a tab a \tab, a carriage return the byte \'0d, other controls dropped, past 127 a \uN? (signed, UTF-16). */
const esc = (s) =>
  str(s).replace(SPECIAL, (ch) => {
    const c = ch.charCodeAt(0);
    if (c === 92 || c === 123 || c === 125) return `\\${ch}`;
    if (c === 10) return '\\line ';
    if (c === 9) return '\\tab ';
    if (c === 13) return "\\'0d";
    if (c < 128) return '';
    return `\\u${c > 32767 ? c - 65536 : c}?`;
  });
// Each run of white space holding a line end one space, matched once per run: /\s*\n\s*/ tried a long run of spaces again from each of its characters.
const oneLine = (s) => str(s).replace(/\s+/g, (ws) => (ws.includes('\n') ? ' ' : ws)).trim();
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const group = (words, s) => (s === '' ? '' : `{${words} ${s}}`);

/* ── paragraphs and styles ── */

const NORMAL = '\\s0\\sa120\\f0\\fs24';
const SIZES = [0, 32, 28, 26, 24, 22, 22];
const headingStyle = (n) => `\\s${n}\\outlinelevel${n - 1}\\keepn\\sb240\\sa120\\f1\\fs${SIZES[n]}${n > 3 ? '\\i' : ''}`;
const QUOTE = '\\s7\\li720\\ri720\\sa120\\f0\\fs24\\i';
const BOX = '\\s7\\li360\\ri360\\sa120\\box\\brdrs\\brdrw10\\brsp100\\f0\\fs24';
const CODE = '\\s8\\sa120\\f2\\fs20';
const STYLESHEET = [
  `{${NORMAL} Normal;}`,
  ...[1, 2, 3, 4, 5, 6].map((n) => `{${headingStyle(n)}\\sbasedon0\\snext0 heading ${n};}`),
  `{${QUOTE}\\sbasedon0\\snext0 Quote;}`,
  `{${CODE}\\sbasedon0\\snext8 Code;}`,
].join('');
/** A paragraph in `style` of RTF text already escaped; nothing when it holds no text. */
const par = (style, text) => (text.trim() === '' ? '' : `\\pard\\plain${style} ${text}\\par`);
const bold = (s) => par(NORMAL, group('\\b', esc(oneLine(s))));

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const WORDS = { strong: '\\b', em: '\\i', s: '\\strike', u: '\\ul' };

/** An address a field may hold: safe (safeUrl), not a #link (RTF has no anchors here) and with no " to end it. */
const fieldUrl = (url) => (url === null || url.startsWith('#') || url.includes('"') ? null : url);
/** `label` linked to `url` as a HYPERLINK field; the label alone when the address is no field's. */
function link(url, label) {
  const to = fieldUrl(url);
  if (to === null) return label;
  return `{\\field{\\*\\fldinst HYPERLINK "${esc(to)}"}{\\fldrslt {\\ul\\cf1 ${label.trim() === '' ? esc(to) : label}}}}`;
}

/**
 * Prose: a marker [n] the doc's notes hold is a \chftn with its {\footnote} where it first comes; a word processor
 * numbers those in the order they come, so where it comes again it is that number, raised.
 */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return group('\\super', `${c.placed.get(n)}`);
      c.placed.set(n, c.placed.size + 1);
      return `{\\super\\chftn}{\\footnote\\plain\\f0\\fs20 {\\super\\chftn} ${esc(c.notes[n - 1])}}`;
    })
    .join('');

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
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': wraps.push('u'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? group('\\f2', esc(text)) : prose(text, c);
  for (const w of wraps) out = group(WORDS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as RTF, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return group('\\b', kids());
    case 'em': case 'italic': return group('\\i', kids());
    case 'strike': case 's': case 'strikethrough': return group('\\strike', kids());
    case 'underline': return group('\\ul', kids());
    case 'code': return group('\\f2', esc(codeValue(n)));
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true));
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

const LEVELS = { heading: undefined, h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const heading = (b, c) => par(headingStyle(levelOf(b)), inline(body(b), c));
const paragraph = (b, c) => par(NORMAL, inline(body(b), c));

/** Paragraphs under an item or a step, indented `twips` to its words; one with an indent of its own (a nested list's) keeps that. */
const under = (rtf, twips) => rtf.replace(/\\pard\\plain\\s\d+/g, `$&\\li${twips}`);

// Each item a paragraph led by its \pntext marker (a bullet, its number, or a checklist's box),
// indented a quarter inch further for each list it is in; the blocks under an item after it, at its words' indent.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  const depth = c.list ?? 0;
  const indent = `\\fi-360\\li${360 * (depth + 1)}`;
  const start = ordered && Number.isSafeInteger(b.start) ? b.start : 1;
  const marker = (item, i) => (b.task === true ? (isMap(item) && item.checked === true ? '☒' : '☐') : ordered ? `${start + i}.` : '•');
  return join(
    items.map((item, i) =>
      join([
        `\\pard\\plain\\s0\\sa60${indent}\\f0\\fs24 {\\pntext ${esc(marker(item, i))}\\tab}${inline(itemContent(item), c)}\\par`,
        under(blocks(listChildren(item), { ...c, list: depth + 1 }), 360 * (depth + 1)),
      ]),
    ),
  );
}

// Steps: an ordered list of each step with a title or blocks (as React keeps them), its title in bold over its blocks.
function steps(b, c) {
  const inner = (s) => asList(itemOf(s, 'steps.steps[]', 'blocks'));
  const kept = asList(b.steps).filter((s) => isMap(s) && (str(s.title) !== '' || inner(s).length));
  return join(kept.map((s, i) => join([par(`${NORMAL}\\fi-360\\li360`, `{\\pntext ${i + 1}.\\tab}${group('\\b', esc(oneLine(s.title)))}`), under(blocks(inner(s), c), 360)])));
}

// A bordered Quote-style paragraph: the tone's label (and the title after a dash) in bold, then the content; then the body's blocks.
function callout(b, c) {
  const content = inline(body(b), c);
  return join([par(BOX, `${group('\\b', esc(calloutLabel(b)))}${content.trim() === '' ? '' : `\\line ${content}`}`), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
}

// The source as written in the Code style, each line end a \line, a carriage return the byte \'0d.
function code(source) {
  // The line ends at the end cut by a walk back from it: /\n+$/ tried a long run of them again from each one.
  const text = str(source);
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
  const src = text.slice(0, end);
  return src.trim() === '' ? '' : par(CODE, esc(src));
}

const equation = (b) => {
  const tex = str(b.tex).trim();
  return b.display === true ? code(tex) : par(NORMAL, group('\\f2', esc(tex)));
};

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  return join([par(QUOTE, inline(body(b), c)), cite && par(`${QUOTE}\\qr`, esc(`— ${oneLine(cite)}`))]);
}

// No picture is embedded: an image is its alt text, then its address as a link.
function image(b, caption = '') {
  const url = safeImageUrl(str(b.src));
  const alt = esc(oneLine(str(b.alt)));
  const to = url === null ? null : fieldUrl(url);
  return join([par(NORMAL, [alt, to === null ? '' : link(to, esc(to))].filter(Boolean).join(' ')), par(NORMAL, group('\\i', esc(oneLine(caption))))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', par(NORMAL, group('\\i', esc(oneLine(b.caption))))]);
}

// \trowd rows of even \cellx widths across 6.5 inches (9360 twips); the head row \trhdr, its cells bold.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const widths = Array.from({ length: n }, (_, j) => `\\cellx${Math.round((9360 * (j + 1)) / n)}`).join('');
  const row = (r, top) => {
    const each = Array.from({ length: n }, (_, j) => `{${top ? '\\b ' : ''}${inline(cellContent(r[j] ?? ''), c)}}\\cell`).join('');
    return `\\trowd\\trgaph108${top ? '\\trhdr' : ''}${widths}\n\\pard\\intbl\\plain\\f0\\fs24 ${each}\\row`;
  };
  return join([head.length ? row(head, true) : '', ...cells.map((r) => row(r, false))]);
}

// The doc's notes are footnotes at their markers; a note no marker placed, and another footnote block's notes, are [n] lines in place.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : par(`${NORMAL}\\fs20`, esc(`[${i + 1}] ${t}`)))));
}

// Another block: its plain text, each paragraph of it a paragraph, each equation in it its TeX in the code font.
const fallback = (b) =>
  heldText(
    b,
    (text) => join(text.split(/\n[ \t]*\n\s*/).map((p) => par(NORMAL, esc(p.trim())))),
    (tex) => group('\\f2', esc(tex)),
  );
const labelled = (label, inner) => join([bold(label), inner]);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph,
  ingress: paragraph,
  eyebrow: paragraph,
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  steps,
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => labelled(t.label, code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))))),
  diff: (b) => labelled([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '), code(str(b.diff))),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), par(NORMAL, esc(str(b.footer).trim()))]),
  equation,
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => labelled(t.label, blocks(asList(t.blocks), c)))),
  expandable: (b, c) => labelled(b.summary, blocks(asList(fieldOf(b, 'blocks')), c)),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '\\pard\\plain\\s0\\sa120\\brdrb\\brdrs\\brdrw10\\brsp20 \\par',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return par(NORMAL, esc(TOO_DEEP));
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));

/** {\info}: the title, the author and, when meta.date opens with a date, its year, month and day as \creatim. */
function info(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const author = metaText(meta.author);
  const date = /^(\d{4})-(\d\d)-(\d\d)/.exec(str(meta.date).trim());
  const parts = [title && `{\\title ${esc(title)}}`, author && `{\\author ${esc(author)}}`, date ? `{\\creatim\\yr${Number(date[1])}\\mo${Number(date[2])}\\dy${Number(date[3])}}` : ''];
  return parts.some(Boolean) ? `{\\info${parts.join('')}}` : '';
}

/**
 * The document as an RTF file: the header (fonts, colours, styles), {\info} of the doc's title,
 * author and date, then each block. Deterministic: no clock, no random id.
 */
export function toRtf(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(note.text) : '')) : [];
  const c = { depth: 0, notes, notesBlock, placed: new Map() };
  const text = join(all.map((b) => block(b, c)));
  return `${join([
    '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1',
    '{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f1\\fswiss\\fcharset0 Arial;}{\\f2\\fmodern\\fcharset0 Courier New;}}',
    '{\\colortbl;\\red5\\green99\\blue193;}',
    `{\\stylesheet${STYLESHEET}}`,
    info(doc),
    text,
    '}',
  ])}\n`;
}
