// SPDX-License-Identifier: Apache-2.0
// toGemtext: a PortableDoc document as gemtext (.gmi), the line-based format Gemini capsules are
// written in. It has no inline markup: a heading is a # ## or ### line (deeper levels as ###), a
// paragraph one line, a link a => line of its own, a list item a * line, a quote a > line and code
// a ``` preformatted block. So each link of a block moves to a => address words line right after
// it, in order, the block keeping its words; an image is a => src alt line; nested list items are
// flattened, a numbered one keeping its number in its words; a callout is a > line of its tone's
// label, then its body; a table a preformatted block of aligned columns; the doc's notes a list at
// its end; a divider a blank line. Each field is read as the plain-text writer reads it, as
// toBBCode does, so the word test (writers-keep-words.test.mjs) holds this writer to the same words.
// A line of the doc's text that would read as gemtext line syntax (=>, #, *, >, ```) gets a
// zero-width space before it, an address passes safeUrl (any other is its words alone), and a
// preformatted block holding ``` has each line led by a space so it cannot close early. Nothing is
// fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, barePath, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ZWSP = '\u200b';
// Led by zero-width spaces too, so the escape fromGemtext takes off leaves the ones the text holds.
const SYNTAX = /^\u200b*(?:=>|#|\*|>|```)/;
/** A line of the doc's text: one that would read as a link, heading, item, quote or toggle gets a zero-width space first. */
const esc = (line) => (SYNTAX.test(line) ? `${ZWSP}${line}` : line);
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
/** Text as gemtext lines: each paragraph of it one line, escaped, a blank line between. */
const lines = (s) => join(str(s).split(/\n[ \t]*\n\s*/).map((p) => esc(oneLine(p))));
const textLine = (s) => esc(oneLine(s));

// A link's address as fromGemtext keeps it: gemini:// and a relative path with no .. step as written, any
// other only when safeUrl keeps it. safeUrl alone knows no gemini:// and no bare path, so a capsule's own links
// were dropped on the way back out.
const CONTROL = /[\x00-\x1f\x7f]/;
const gemini = (t) => /^gemini:\/\/[^/\s]/i.test(t) && !CONTROL.test(t);
const DOT_DOT = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
function gemUrl(href) {
  const t = str(href).trim();
  if (gemini(t)) return t;
  return safeUrl(str(href)) ?? (barePath(t) && !DOT_DOT.test(t) ? t : null);
}
const gemImageUrl = (src) => (gemini(str(src).trim()) ? str(src).trim() : safeImageUrl(src));

// The links of the block writing now, each { url, words }, written as => lines after it.
let links = [];
// An address on a => line: the whitespace that would end it percent-encoded.
const urlEsc = (u) => u.replace(/\s/g, (c) => encodeURIComponent(c));
function linkLine(url, words = '') {
  const w = oneLine(words);
  return `=> ${urlEsc(url)}${w && w !== url ? ` ${w}` : ''}`;
}
/** A link's words, its safe address kept for a => line after the block; an unsafe one is its words alone. */
function link(url, words) {
  if (url !== null) links.push({ url, words });
  return words;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

function leaf(n, linked) {
  let text = leafValue(n);
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'link': if (i === firstLink && !linked) url = gemUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  return url === undefined ? text : link(url, text);
}

/** Inline content as its words, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return TOO_DEEP;
  if (typeof nodes === 'string' || typeof nodes === 'number') return str(nodes);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': case 'em': case 'italic': case 'strike': case 's': case 'strikethrough': case 'underline': return kids();
    case 'code': return str(codeValue(n));
    case 'link': return linked ? kids() : link(gemUrl(n.href), kids(true));
    case 'wikilink': return (str(n.alias) || inlineText(n.children) || str(n.target)).trim();
    case 'blockref': return `^${str(n.anchor)}`;
    case 'tag': return `#${str(n.name)}`;
    case 'chip': return [str(n.text), str(n.note)].filter(Boolean).join(' — ');
    case 'valueref': return typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback);
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : objectText(n);
    }
  }
}

/* ── blocks ── */

const HEADING_TYPES = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = HEADING_TYPES[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(HEADING_TYPES, b.type));
/** Words as a heading line: gemtext has three levels, so a deeper one is ###. */
const headingOf = (level, t) => (t === '' ? '' : `${'#'.repeat(Math.min(level, 3))} ${t}`);
const heading = (b) => headingOf(levelOf(b), oneLine(inline(body(b))));

// Each item a * line, a checklist's box ☐ or ☒, a numbered one its number; a nested list's items
// flattened under it, an item's other blocks on their own lines after its words.
function list(b, c, ordered = b.ordered === true) {
  const out = [];
  let n = Number.isSafeInteger(b.start) ? b.start : 1;
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const num = ordered ? `${n++}. ` : '';
    out.push(`* ${num}${box}${oneLine(inline(itemContent(it)))}`.trimEnd());
    for (const k of listChildren(it)) {
      const kid = block(k, { ...c, depth: c.depth + 1 });
      if (typeof kid === 'string' && kid !== '') out.push(kid);
    }
  }
  return out.join('\n');
}

/** Lines as a quote: each a > line, blank ones left out. */
const quoted = (s) => str(s).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `> ${l}`).join('\n');
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return quoted(join([inline(body(b)), cite && `— ${oneLine(cite)}`], '\n'));
}
// A callout: a > line of its tone's label (and title), its words, then its body's blocks.
const callout = (b, c) => join([`> ${calloutLabel(b)}`, quoted(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n');

// The text without the line ends that close it, walked back once from its end: /\n+$/ retried at each line end of
// a run inside it, scanned the run, met the text after it and failed, so took time squared in the run.
function trimEndNewlines(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end -= 1;
  return s.slice(0, end);
}

/** Lines as a preformatted block, the alt text after its opening ```; a block holding ``` has each line led by a space. */
function pre(source, alt = '') {
  const src = trimEndNewlines(str(source));
  if (src.trim() === '') return '';
  const body = src.includes('```') ? src.split('\n').map((l) => ` ${l}`).join('\n') : src;
  const a = oneLine(alt);
  return `\`\`\`${a}\n${body}\n\`\`\``;
}

// Gemtext has no maths: an equation is its TeX, a displayed one a preformatted block of its own.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? pre(tex, 'tex') : textLine(tex);
}

// => address alt for an image; an unsafe one its alt alone; a caption a line after.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : gemImageUrl(src);
  const alt = oneLine(str(b.alt));
  return join([url === null ? textLine(alt) : linkLine(url, alt), textLine(caption)], '\n');
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', textLine(b.caption)]);
}

const cell = (c) => oneLine(inline(cellContent(c)));
const width = (s) => [...s].length;
// A table as a preformatted block: each column padded to its widest cell, parted by two spaces, a line of - under the head.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = [...(head.length ? [head] : []), ...cells].map((r) => Array.from({ length: n }, (_, j) => cell(r[j] ?? '')));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, width(r[j])), 1));
  const text = rows.map((r) => r.map((x, j) => x + ' '.repeat(widths[j] - width(x))).join('  ').trimEnd());
  if (head.length) text.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  return pre(text.join('\n'));
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const noteLines = (notes) => notes.map((t, i) => (t ? `* [${i + 1}] ${t}` : '')).filter(Boolean).join('\n');
// The doc's notes, a list at its end; another footnote block's notes are a list in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b)));

// Another block: its plain text as lines, each equation in it kept as its TeX.
const fallback = (b) => heldText(b, lines, (tex) => tex);

const DIVIDER = Symbol('divider');
const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => lines(inline(body(b))),
  ingress: (b) => lines(inline(body(b))),
  eyebrow: (b) => lines(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => pre(codeSource(b), b.lang),
  // Each code tab its label over its code; a diff its file over its own, the language as alt text.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([textLine(t.label), pre(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)], '\n'))),
  diff: (b) => join([textLine(b.file), pre(str(b.diff), oneLine(b.lang) || 'diff')], '\n'),
  diagram: (b) => join([pre(str(b.source), 'mermaid'), textLine(b.caption)], '\n'),
  terminal: (b, c) => join([textLine(b.title), blocks(asList(fieldOf(b, 'children')), c), textLine(b.footer)]),
  equation,
  expandable: (b, c) => join([textLine(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([textLine(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => DIVIDER,
};

/** A block as gemtext, the => lines of its links after it. */
function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return TOO_DEEP;
  const type = str(b.type);
  const outer = links;
  links = [];
  try {
    const out = (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c);
    if (out === DIVIDER) return out;
    return join([out.trim(), links.map((l) => linkLine(l.url, l.words)).join('\n')], '\n');
  } catch {
    return '';
  } finally {
    links = outer;
  }
}

/** Blocks one level below the context's, a blank line between; a divider one more. */
function blocks(list, c) {
  let out = '';
  let gap = '';
  for (const b of asList(list)) {
    const s = block(b, { ...c, depth: c.depth + 1 });
    if (s === DIVIDER) gap = '\n';
    else if (s !== '') {
      out = out === '' ? s : `${out}\n\n${gap}${s}`;
      gap = '';
    }
  }
  return out;
}

/**
 * The document as gemtext: the title as a # heading (none when the first block is a heading
 * saying it), then the blocks, then the doc's footnotes as a list.
 */
export function toGemtext(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: -1, notesBlock };
  const out = join([named && !said ? headingOf(1, named) : '', blocks(all, c), noteLines(notesBlock ? notesOf(notesBlock) : [])]);
  return out === '' ? '' : `${out}\n`;
}
