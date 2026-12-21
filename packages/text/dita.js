// SPDX-License-Identifier: Apache-2.0
// toDita: a PortableDoc document as a DITA topic, the XML technical writing teams publish with
// DITA-OT. A heading opens a <section> (DITA nests none, so a deeper one inside it is a bold <p>);
// lists, steps, tables, code, notes, figures, footnotes and equations have their DITA form; any
// other block is its plain text (toPlainText), escaped. Each field is read as toDocBook reads it,
// so the word test (writers-keep-words.test.mjs) holds this writer to the same words. Every piece
// of the doc's text and every attribute value is XML-escaped; nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { slug } from './heading-anchors.js';
import { toExcerpt } from './index.js';

// What XML 1.0 cannot hold (control characters, a lone surrogate) is the replacement character.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text escaped for XML, in an element or an attribute. */
const esc = (s) => str(s).replace(NOT_XML, '�').replace(/[&<>"]/g, (c) => ESC[c]);
// A white space run holding a line break is one space, any other run is kept. One greedy \s+ per run, in
// linear time: /\s*\n\s*/ tried every start in a long run with no break, quadratic in its length.
const oneLine = (s) => s.replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run)).trim();
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const lineJoin = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const para = (s) => (lineJoin(s) === '' ? '' : `<p>${lineJoin(s)}</p>`);
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map(para).join('');
const bold = (s) => (nonblank(s) ? `<p><b>${esc(oneLine(str(s)))}</b></p>` : '');
// An id DITA takes: an XML name with no colon.
const ID = /^[A-Za-z_][\w.-]*$/;

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wrap = (tag, s) => (s.trim() === '' ? s : `<${tag}>${s}</${tag}>`);
const MARKS = { strong: 'b', em: 'i', s: 'line-through', u: 'u' };

// A link to a section of this doc is an <xref> to its id in the topic; any other safe address an external one.
function href(url, label, c) {
  if (url === null) return label;
  const id = url.startsWith('#') ? url.slice(1) : '';
  if (c.ids.has(id)) return label.trim() === '' ? `<xref href="#${c.topic}/${id}"/>` : `<xref href="#${c.topic}/${id}">${label}</xref>`;
  return `<xref href="${esc(url)}" scope="external" format="html">${label.trim() === '' ? esc(url) : label}</xref>`;
}

/** Prose: a marker [n] the doc's notes hold is an <fn> of note n where it first comes, an <xref type="fn"> where it comes again. */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return `<xref href="#${c.topic}/fn-${n}" type="fn"/>`;
      c.placed.add(n);
      return `<fn id="fn-${n}">${esc(c.notes[n - 1])}</fn>`;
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
  let out = code ? wrap('codeph', esc(text)) : prose(text, c);
  for (const w of wraps) out = wrap(MARKS[w], out);
  return url === undefined ? out : href(url, out, c);
}

/** Inline content as DITA, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return wrap('b', kids());
    case 'em': case 'italic': return wrap('i', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('line-through', kids());
    case 'underline': return wrap('u', kids());
    case 'code': return wrap('codeph', esc(codeValue(n)));
    case 'link': return linked ? kids() : href(safeUrl(str(n.href)), kids(true), c);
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
const headingText = (b, c) => oneLine(inline(body(b), c));
// A heading where DITA has no section: its words in bold, its level as the outputclass, its id kept.
function boldHeading(b, c, id = '') {
  const t = headingText(b, c);
  return t === '' ? '' : `<p${id && ` id="${id}"`} outputclass="h${levelOf(b)}"><b>${t}</b></p>`;
}

// <ul> and <ol> (DITA's <ol> has no start); a checklist a <ul outputclass="checklist"> whose items
// are outputclass "checked" or "unchecked"; a nested list under its item's words.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const inner = (item) => `<p>${lineJoin(inline(itemContent(item), c))}</p>${blocks(listChildren(item), c)}`;
  if (b.task === true) {
    const box = (item) => (isMap(item) && item.checked === true ? 'checked' : 'unchecked');
    return `<ul outputclass="checklist">${items.map((item) => `<li outputclass="${box(item)}">${inner(item)}</li>`).join('')}</ul>`;
  }
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((item) => `<li>${inner(item)}</li>`).join('')}</${tag}>`;
}

// Steps: a generic topic has no <steps>, so an <ol> whose items are each step's title over its blocks.
function steps(b, c) {
  const kept = asList(b.steps)
    .filter(isMap)
    .map((s) => [esc(oneLine(str(s.title))), blocks(asList(itemOf(s, 'steps.steps[]', 'blocks')), c)])
    .filter(([title, inner]) => title !== '' || inner !== '');
  return kept.length ? `<ol outputclass="steps">${kept.map(([title, inner]) => `<li>${title && `<p>${title}</p>`}${inner}</li>`).join('')}</ol>` : '';
}

// DITA's note types, by the tone as written; another tone is a note.
const NOTES = { info: 'note', note: 'note', neutral: 'note', peace: 'note', important: 'important', success: 'tip', tip: 'tip', warning: 'warning', warn: 'warning', caution: 'caution', danger: 'danger', error: 'danger', loss: 'danger' };
// A <note type>: the title in bold leading its content, then every block of its body.
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const type = Object.hasOwn(NOTES, tone) ? NOTES[tone] : 'note';
  const title = esc(oneLine(nonblank(b.title)));
  const content = lineJoin(inline(body(b), c));
  const lead = title || content ? `<p>${[title && `<b>${title}</b>`, content].filter(Boolean).join(' ')}</p>` : '';
  const inner = lead + blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  return `<note type="${type}">${inner || '<p/>'}</note>`;
}

/** `s` without the line ends that close it, walked back once from its end: /\n+$/ tried again from each
 * line end of a run that something follows, so a long run inside the code took quadratic time. */
function dropLineEnds(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return end === s.length ? s : s.slice(0, end);
}

// <codeblock outputclass="language-x"> of the source as written; a carriage return as &#13;, which a parser keeps.
// A source whose first line is blank or only spaces gets one line end more after the tag: a reader drops a
// blank first line as the line end of the tag itself (fromDita does), so the code's own first line stays.
function code(source, lang) {
  const src = dropLineEnds(str(source));
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  const lead = /^[ \t]*[\r\n]/.test(src) ? '\n' : '';
  return `<codeblock${l ? ` outputclass="language-${l}"` : ''}>${lead}${esc(src).replace(/\r/g, '&#13;')}</codeblock>`;
}

// The equation domain: <equation-block> displayed, <equation-inline> in a paragraph, the TeX as written.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? `<equation-block>${esc(tex)}</equation-block>` : `<p><equation-inline>${esc(tex)}</equation-inline></p>`;
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  if (t === '' && !cite) return '';
  return `<lq>${t}${cite && `<p><cite>${esc(oneLine(cite))}</cite></p>`}</lq>`;
}

// An <image> with its <alt> and a size in pixels; with a caption, a <fig> titled by it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const size = ['width', 'height'].map((k) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? ` ${k}="${str(b[k]).trim()}px"` : '')).join('');
  const img = `<image href="${esc(url)}"${size} placement="break">${alt ? `<alt>${esc(alt)}</alt>` : ''}</image>`;
  return cap ? `<fig><title>${esc(cap)}</title>${img}</fig>` : img;
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<p><i>${caption}</i></p>`]);
}

// A <table> of one <tgroup>, the head row in <thead>; a table of only a head row has it as its body.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `<row>${Array.from({ length: n }, (_, j) => `<entry>${oneLine(inline(cellContent(r[j] ?? ''), c))}</entry>`).join('')}</row>`;
  const [top, rows] = cells.length ? [head, cells] : [[], [head]];
  return `<table><tgroup cols="${n}">${top.length ? `<thead>${row(top)}</thead>` : ''}<tbody>${rows.map(row).join('')}</tbody></tgroup></table>`;
}

// The doc's notes are <fn>s at their markers; a note no marker placed, and another footnote block's notes, are [n] words in place.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : `<p>${esc(`[${i + 1}] ${t}`)}</p>`)));
}

// Another block: its plain text, escaped, each equation in it kept as an inline equation of its TeX.
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => `<equation-inline>${esc(tex)}</equation-inline>`);

const HANDLERS = {
  heading: (b, c) => boldHeading(b, c),
  h1: (b, c) => boldHeading(b, c),
  h2: (b, c) => boldHeading(b, c),
  h3: (b, c) => boldHeading(b, c),
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  steps,
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  expandable: (b, c) => `<div outputclass="expandable">${bold(b.summary)}${blocks(asList(fieldOf(b, 'blocks')), c) || '<p/>'}</div>`,
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return `<p>${esc(TOO_DEEP)}</p>`;
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/**
 * The top-level blocks: a heading opens a <section> when none is open or its level is the open
 * one's or lower, closing that one; a deeper heading, which DITA cannot nest, is a bold <p>.
 */
function sections(all, c, ids) {
  const out = [];
  let open = 0;
  for (const b of all) {
    const t = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? headingText(b, c) : '';
    if (t === '') {
      const s = block(b, c);
      if (s !== '') out.push(s);
      continue;
    }
    const level = levelOf(b);
    const id = ids.has(b) ? ` id="${ids.get(b)}"` : '';
    if (open && level > open) {
      out.push(boldHeading(b, c, ids.get(b) ?? ''));
      continue;
    }
    if (open) out.push('</section>');
    open = level;
    out.push(`<section${id}><title>${t}</title>`);
  }
  if (open) out.push('</section>');
  return join(out);
}

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const MARKER = /\[\d+\]/g;
const SUMMARY_SKIP = new Set([...Object.keys(LEVELS), 'footnote']);

/**
 * The doc's first words for <shortdesc>, unescaped: its excerpt, headings, footnotes and their markers left
 * out. fromDita reads a <shortdesc> holding just these words of the blocks after it as the summary it is,
 * not as a paragraph of its own.
 */
export function firstWords(all) {
  const kept = all.filter((b) => isMap(b) && !SUMMARY_SKIP.has(str(b.type)));
  const text = toExcerpt({ blocks: kept }, { chars: 250 }).replaceAll(TOO_DEEP, '').replace(MARKER, '');
  return text.replace(/\s+/g, ' ').trim();
}
const summary = (all) => esc(firstWords(all));

/**
 * The document as a DITA topic: the topic DOCTYPE, an id from the title's slug, xml:lang from
 * meta.lang, the <title>, a <shortdesc> of the doc's excerpt (a doc only: a bare list of blocks has
 * none), then the <body>, each heading opening a <section> with its id.
 */
export function toDita(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const rawTitle = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const s = slug(rawTitle);
  const topic = s === '' ? 'topic' : /^[\p{L}_]/u.test(s) ? s : `topic-${s}`;
  // The ids written: the topic's, fn-n for each note, then each top-level heading's own, the first of each.
  const taken = new Set([topic, ...notes.map((_, i) => `fn-${i + 1}`)]);
  const ids = new Map();
  for (const b of all) {
    const id = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? nonblank(b.id) : '';
    if (ID.test(id) && !taken.has(id)) {
      taken.add(id);
      ids.set(b, id);
    }
  }
  const c = { depth: 0, notes, notesBlock, placed: new Set(), ids: new Set(ids.values()), topic };
  const text = sections(all, c, ids);
  const short = isMap(doc) ? summary(all) : '';
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? ` xml:lang="${meta.lang.trim()}"` : '';
  return `${join([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE topic PUBLIC "-//OASIS//DTD DITA Topic//EN" "topic.dtd">',
    `<topic id="${topic}"${lang}>`,
    rawTitle ? `<title>${esc(rawTitle)}</title>` : '<title/>',
    short && `<shortdesc>${short}</shortdesc>`,
    text ? `<body>\n${text}\n</body>` : '<body/>',
    '</topic>',
  ])}\n`;
}
