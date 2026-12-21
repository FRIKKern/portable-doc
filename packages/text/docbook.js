// SPDX-License-Identifier: Apache-2.0
// toDocBook: a PortableDoc document as a DocBook 5 article, the XML technical publishing chains
// (DocBook XSL, Oxygen) take. Headings open nested <section>s, lists, steps, tables, code, callouts,
// figures, footnotes and equations have their DocBook form; any other block is its plain text
// (toPlainText), escaped, with an equation inside it kept as its TeX. Each field is read as
// toConfluence reads it, so the word test (writers-keep-words.test.mjs) holds this writer to the
// same words. Every piece of the doc's text and every attribute value is XML-escaped; nothing is
// fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What XML 1.0 cannot hold (control characters, a lone surrogate) is the replacement character.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const xmlChars = (s) => str(s).replace(NOT_XML, '�');
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text escaped for XML, in an element or an attribute. */
const esc = (s) => xmlChars(s).replace(/[&<>"]/g, (c) => ESC[c]);
// Text on one line: each run of white space holding a \n is one space, other runs kept. The same
// output /\s*\n\s*/g gave (it matched exactly those runs, whole), but each run is read once, not
// once per space, so a long run of spaces stays linear.
const oneLine = (s) => s.replace(/\s+/g, (ws) => (ws.includes('\n') ? ' ' : ws)).trim();
const join = (parts) => parts.filter((p) => p !== '').join('\n');
// Inline content as one paragraph: its lines kept, a blank one dropped.
const lineJoin = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const para = (s) => (lineJoin(s) === '' ? '' : `<para>${lineJoin(s)}</para>`);
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map(para).join('');
const bold = (s) => (nonblank(s) ? `<para><emphasis role="strong">${esc(oneLine(str(s)))}</emphasis></para>` : '');
// An id DocBook takes as xml:id: an XML name with no colon.
const ID = /^[A-Za-z_][\w.-]*$/;

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in its DocBook form ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wrap = (tag, s, attrs = '') => (s.trim() === '' ? s : `<${tag}${attrs}>${s}</${tag}>`);
const MARKS = { strong: ['emphasis', ' role="strong"'], em: ['emphasis', ''], s: ['emphasis', ' role="strikethrough"'], u: ['emphasis', ' role="underline"'] };

// A link to a section of this doc is <link linkend>; any other safe address <link xlink:href>.
function href(url, label, c) {
  if (url === null) return label;
  const id = url.startsWith('#') ? url.slice(1) : '';
  if (c.ids.has(id)) return label.trim() === '' ? `<xref linkend="${id}"/>` : `<link linkend="${id}">${label}</link>`;
  return `<link xlink:href="${esc(url)}">${label.trim() === '' ? esc(url) : label}</link>`;
}

/**
 * Prose: a footnote marker [n] the doc's notes hold is a <footnote> of note n in its place, and a
 * <footnoteref> where the same note's marker comes again, so a note is written once.
 */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return `<footnoteref linkend="fn-${n}"/>`;
      c.placed.add(n);
      return `<footnote xml:id="fn-${n}"><para>${esc(c.notes[n - 1])}</para></footnote>`;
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
  let out = code ? wrap('literal', esc(text)) : prose(text, c);
  for (const w of wraps) out = wrap(MARKS[w][0], out, MARKS[w][1]);
  return url === undefined ? out : href(url, out, c);
}

/** Inline content as DocBook, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const marked = (key) => wrap(MARKS[key][0], kids(), MARKS[key][1]);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return marked('strong');
    case 'em': case 'italic': return marked('em');
    case 'strike': case 's': case 'strikethrough': return marked('s');
    case 'underline': return marked('u');
    case 'code': return wrap('literal', esc(codeValue(n)));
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

// A heading inside another block, where DocBook has no section: a bridgehead.
function bridgehead(b, c) {
  const t = headingText(b, c);
  return t === '' ? '' : `<bridgehead renderas="sect${Math.min(levelOf(b), 5)}">${t}</bridgehead>`;
}

// <itemizedlist>, <orderedlist startingnumber>, a checklist an <itemizedlist role="checklist">
// whose items are role="checked" or role="unchecked"; a nested list under its item's words.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const inner = (item) => `<para>${lineJoin(inline(itemContent(item), c))}</para>${blocks(listChildren(item), c)}`;
  if (b.task === true) {
    const box = (item) => (isMap(item) && item.checked === true ? 'checked' : 'unchecked');
    return `<itemizedlist role="checklist">${items.map((item) => `<listitem role="${box(item)}">${inner(item)}</listitem>`).join('')}</itemizedlist>`;
  }
  const tag = ordered ? 'orderedlist' : 'itemizedlist';
  const start = ordered && Number.isInteger(b.start) && b.start !== 1 ? ` startingnumber="${b.start}"` : '';
  return `<${tag}${start}>${items.map((item) => `<listitem>${inner(item)}</listitem>`).join('')}</${tag}>`;
}

// DocBook's admonitions, by the tone as written; another tone is a note.
const ADMONITIONS = { info: 'note', note: 'note', neutral: 'note', peace: 'note', important: 'important', success: 'tip', tip: 'tip', warning: 'warning', warn: 'warning', danger: 'caution', caution: 'caution', error: 'caution', loss: 'caution' };
// The callout's title, then its content and every block of its body.
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const tag = Object.hasOwn(ADMONITIONS, tone) ? ADMONITIONS[tone] : 'note';
  const title = esc(oneLine(nonblank(b.title)));
  const inner = para(inline(body(b), c)) + blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  return `<${tag}>${title && `<title>${title}</title>`}${inner || '<para/>'}</${tag}>`;
}

// Steps: a <procedure>, each <step> its title over its blocks, as React numbers them; a step with
// neither a title nor blocks is left out, and a step must hold a block, so a bare title gets <para/>.
function steps(b, c) {
  const kept = asList(b.steps).filter(isMap).filter((s) => str(s.title) !== '' || asList(itemOf(s, 'steps.steps[]', 'blocks')).length);
  const step = (s) => {
    const title = esc(oneLine(str(s.title)));
    return `<step>${title && `<title>${title}</title>`}${blocks(asList(itemOf(s, 'steps.steps[]', 'blocks')), c) || '<para/>'}</step>`;
  };
  return kept.length ? `<procedure>${kept.map(step).join('')}</procedure>` : '';
}

// <programlisting language> of the source as written; a carriage return as &#13;, which a parser keeps.
// Its last newlines are cut in one pass from the end: /\n+$/ tried each newline of a run as a start,
// so a long run took quadratic time.
function code(source, lang) {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return `<programlisting${l ? ` language="${l}"` : ''}>${esc(src).replace(/\r/g, '&#13;')}</programlisting>`;
}

const mathphrase = (tex) => `<mathphrase role="tex">${esc(tex)}</mathphrase>`;
// A displayed equation as <equation>, an inline one as <inlineequation> in a paragraph: the TeX as written.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? `<equation>${mathphrase(tex)}</equation>` : `<para><inlineequation>${mathphrase(tex)}</inlineequation></para>`;
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  if (t === '' && !cite) return '';
  return `<blockquote>${cite && `<attribution>${esc(oneLine(cite))}</attribution>`}${t || '<para/>'}</blockquote>`;
}

// A <mediaobject> with the alt as <alt> and a size in pixels; with a caption, a <figure> titled by it.
// An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const size = [['width', 'contentwidth'], ['height', 'contentdepth']].map(([k, a]) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? ` ${a}="${str(b[k]).trim()}px"` : '')).join('');
  const media = `<mediaobject>${alt ? `<alt>${esc(alt)}</alt>` : ''}<imageobject><imagedata fileref="${esc(url)}"${size}/></imageobject></mediaobject>`;
  return cap ? `<figure><title>${esc(cap)}</title>${media}</figure>` : media;
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<para><emphasis>${caption}</emphasis></para>`]);
}

// An <informaltable> of one <tgroup>, the head row in <thead>; a table of only a head row has it as its body.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `<row>${Array.from({ length: n }, (_, j) => `<entry>${oneLine(inline(cellContent(r[j] ?? ''), c))}</entry>`).join('')}</row>`;
  const [top, rows] = cells.length ? [head, cells] : [[], [head]];
  return `<informaltable><tgroup cols="${n}">${top.length ? `<thead>${row(top)}</thead>` : ''}<tbody>${rows.map(row).join('')}</tbody></tgroup></informaltable>`;
}

// The doc's notes are <footnote>s at their markers; a note no marker placed, and another footnote
// block's notes, are shown in place as [n] words.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : `<para>${esc(`[${i + 1}] ${t}`)}</para>`)));
}

// Another block: its plain text, escaped, each equation in it kept as an inline equation of its TeX.
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => `<inlineequation>${mathphrase(tex)}</inlineequation>`);

const HANDLERS = {
  heading: bridgehead,
  h1: bridgehead,
  h2: bridgehead,
  h3: bridgehead,
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  steps,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  // Each tab its label in bold over its blocks.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  expandable: (b, c) => {
    const summary = esc(oneLine(nonblank(b.summary)));
    return `<sidebar>${summary && `<title>${summary}</title>`}${blocks(asList(fieldOf(b, 'blocks')), c) || '<para/>'}</sidebar>`;
  },
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return `<para>${esc(TOO_DEEP)}</para>`;
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/** The top-level blocks: each heading opens a <section>, closing those of its level and below. */
function sections(all, c, sectionId) {
  const out = [];
  const open = [];
  for (const b of all) {
    const t = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? headingText(b, c) : '';
    if (t === '') {
      const s = block(b, c);
      if (s !== '') out.push(s);
      continue;
    }
    const level = levelOf(b);
    while (open.length && open.at(-1) >= level) {
      open.pop();
      out.push('</section>');
    }
    open.push(level);
    out.push(`<section${sectionId.has(b) ? ` xml:id="${sectionId.get(b)}"` : ''}><title>${t}</title>`);
  }
  for (let i = 0; i < open.length; i++) out.push('</section>');
  return join(out);
}

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * The document as a DocBook 5 article: the DocBook namespace, xml:lang from meta.lang, an <info>
 * of the doc's title, an <author> for each of meta.author's names, meta.date as <date> and
 * meta.description as <abstract>, then the blocks, each heading opening a <section> with its id as xml:id.
 */
export function toDocBook(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  // The ids written: fn-n for each note, then each top-level heading's own, the first of each.
  const ids = new Set(notes.map((_, i) => `fn-${i + 1}`));
  const sectionId = new Map();
  for (const b of all) {
    const id = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? nonblank(b.id) : '';
    if (ID.test(id) && !ids.has(id)) {
      ids.add(id);
      sectionId.set(b, id);
    }
  }
  const c = { depth: 0, notes, notesBlock, placed: new Set(), ids: new Set(sectionId.values()) };
  const text = sections(all, c, sectionId);
  const title = isMap(doc) ? esc(oneLine(nonblank(doc.title))) : '';
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? ` xml:lang="${meta.lang.trim()}"` : '';
  // meta.author: a name, or a list of names or of { name }; meta.date and meta.description as written.
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => esc(oneLine(nonblank(isMap(a) ? a.name : a)))).filter(Boolean);
  const [date, about] = [meta.date, meta.description].map((v) => esc(oneLine(nonblank(v))));
  const info = [
    title && `<title>${title}</title>`,
    ...names.map((n) => `<author><personname>${n}</personname></author>`),
    date && `<date>${date}</date>`,
    about && `<abstract><para>${about}</para></abstract>`,
  ].join('');
  return `${join([
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0"${lang}>`,
    info && `<info>${info}</info>`,
    text,
    '</article>',
  ])}\n`;
}
