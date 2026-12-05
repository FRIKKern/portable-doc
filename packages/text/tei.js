// SPDX-License-Identifier: Apache-2.0
// toTei: a PortableDoc document as a TEI P5 document, the XML libraries, archives and digital
// humanities editions take. A <teiHeader> from the title and meta, then a <body> where each heading
// opens a <div> nested by level, with <head>. Marks are <hi rend>, links <ref target>, images
// <figure>, tables <table>, lists <list>, quotes <quote>, code <ab type="code">, math <formula>,
// callouts <note type>, footnotes <note place="foot"> and a run of citeDoc's ref- paragraphs a
// <listBibl>. Any other block is its plain text (heldText) as <p>. Each field is read as toDocBook
// reads it, so the word test holds this writer to the same words. Every piece of the doc's text and
// every attribute value goes through esc; nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutTone } from './callout-tone.js';
import { fieldOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What XML 1.0 cannot hold (control characters, U+FFFE, U+FFFF, a lone surrogate) is U+FFFD.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text escaped for XML, in an element or an attribute: the one escape all doc text goes through. */
const esc = (s) => str(s).replace(NOT_XML, '\ufffd').replace(/[&<>"]/g, (c) => ESC[c]);
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const lineJoin = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const para = (s, attrs = '') => (lineJoin(s) === '' ? '' : `<p${attrs}>${lineJoin(s)}</p>`);
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map((x) => para(x)).join('');
// An id TEI takes as xml:id: an XML name with no colon.
const ID = /^[A-Za-z_][\w.-]*$/;
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const hi = (rend, s) => (s.trim() === '' ? s : `<hi rend="${rend}">${s}</hi>`);
const REND = { bold: 'bold', strong: 'bold', italic: 'italic', em: 'italic', underline: 'underline', strike: 'strikethrough', s: 'strikethrough', strikethrough: 'strikethrough', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const ref = (url, label) => (url === null ? label : `<ref target="${esc(url)}">${label.trim() === '' ? esc(url) : label}</ref>`);

// A footnote marker [n] the doc's notes hold is a <note place="foot"> in its place, a <ref> to it where it comes again.
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return `<ref target="#fn-${n}">${esc(part)}</ref>`;
      c.placed.add(n);
      return `<note place="foot" n="${n}" xml:id="fn-${n}">${esc(c.notes[n - 1])}</note>`;
    })
    .join('');

function leaf(n, c, linked) {
  let text = leafValue(n);
  let code = false;
  const rends = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(REND, name)) rends.push(REND[name]);
    else if (name === 'code') code = true;
    else if (name === 'link' && i === firstLink && !linked) url = safeUrl(markAttr(m, 'href'));
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = code ? (text.trim() === '' ? esc(text) : `<code>${esc(text)}</code>`) : prose(text, c);
  for (const r of rends) out = hi(r, out);
  return url === undefined ? out : ref(url, out);
}

/** Inline content as TEI, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const type = str(n.type);
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  if (type === 'text') return leaf(n, c, linked);
  if (Object.hasOwn(REND, type)) return hi(REND[type], kids());
  switch (type) {
    case 'code': return codeValue(n).trim() === '' ? esc(codeValue(n)) : `<code>${esc(codeValue(n))}</code>`;
    case 'link': return linked ? kids() : ref(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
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
// A heading inside another block, where no <div> can open: a paragraph marked as one.
const innerHeading = (b, c) => para(headingText(b, c), ` rend="h${levelOf(b)}"`);

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBold = (n) => isMap(n) && (REND[str(n.type)] === 'bold' || (n.type === 'text' && asList(n.marks).some((m) => REND[markName(m)] === 'bold')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBold(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// <list rend="bulleted|numbered">, a checklist's items rend="checked|unchecked", a definition list <list type="gloss">.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return `<list type="gloss">${items.map((it) => `<label>${esc(oneLine(inlineText(itemContent(it))))}</label><item>${blocks(it.children, c)}</item>`).join('')}</list>`;
  }
  const box = (it) => (b.task !== true ? '' : ` rend="${isMap(it) && it.checked === true ? 'checked' : 'unchecked'}"`);
  const inner = (it) => `${lineJoin(inline(itemContent(it), c))}${blocks(listChildren(it), c)}`;
  const start = ordered && Number.isSafeInteger(b.start) && b.start !== 1 ? ` n="${b.start}"` : '';
  return `<list rend="${ordered ? 'numbered' : 'bulleted'}"${start}>${items.map((it) => `<item${box(it)}>${inner(it)}</item>`).join('')}</list>`;
}

// The tone as calloutTone reads it, an alias as its tone; the title as a <label>, then the content and body.
function callout(b, c) {
  const title = esc(oneLine(nonblank(b.title)));
  const inner = para(inline(body(b), c)) + blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  return `<note type="${calloutTone(b.tone)}">${title && `<label>${title}</label>`}${inner}</note>`;
}

// <ab type="code" subtype="lang"> of the source as written; a carriage return as &#13;, which a parser keeps.
function code(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return `<ab type="code"${l ? ` subtype="${l}"` : ''}>${esc(src).replace(/\r/g, '&#13;')}</ab>`;
}

const formula = (tex, display = false) => `<formula notation="TeX"${display ? ' rend="display"' : ''}>${esc(tex)}</formula>`;
const equation = (b) => (str(b.tex).trim() === '' ? '' : `<p>${formula(str(b.tex).trim(), b.display === true)}</p>`);

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  if (t === '' && !cite) return '';
  const q = `<quote>${t}</quote>`;
  return cite ? `<cit>${q}<bibl>${esc(oneLine(cite))}</bibl></cit>` : q;
}

// A <figure>: the caption as <head>, a <graphic url> with a size in pixels, the alt as <figDesc>. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const size = ['width', 'height'].map((k) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? ` ${k}="${str(b[k]).trim()}px"` : '')).join('');
  return `<figure>${cap && `<head>${esc(cap)}</head>`}<graphic url="${esc(url)}"${size}/>${alt && `<figDesc>${esc(alt)}</figDesc>`}</figure>`;
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<p><hi rend="italic">${caption}</hi></p>`]);
}

// A <table>, the head row <row role="label">; a table of only a head row has it as a plain row.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, role = '') => `<row${role}>${Array.from({ length: n }, (_, j) => `<cell>${oneLine(inline(cellContent(r[j] ?? ''), c))}</cell>`).join('')}</row>`;
  const [top, rows] = cells.length ? [head, cells] : [[], [head]];
  return `<table cols="${n}">${top.length ? row(top, ' role="label"') : ''}${rows.map((r) => row(r)).join('')}</table>`;
}

// The doc's notes are <note place="foot">s at their markers; a note no marker placed, and another footnote block's notes, are [n] words.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : `<p>${esc(`[${i + 1}] ${t}`)}</p>`)));
}

// Another block: its plain text, escaped, each equation in it kept as a <formula> of its TeX.
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => formula(tex));

const HANDLERS = {
  heading: innerHeading,
  h1: innerHeading,
  h2: innerHeading,
  h3: innerHeading,
  paragraph: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  equation,
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return `<p>${esc(TOO_DEEP)}</p>`;
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

const isRef = (b) => isMap(b) && b.type === 'paragraph' && /^ref-/.test(str(b.id)) && ID.test(str(b.id));

/** The top-level blocks: each heading opens a <div>, closing those of its level and below; a run of ref- paragraphs is one <listBibl>. */
function sections(all, c, divId) {
  const out = [];
  const open = [];
  for (let i = 0; i < all.length; i++) {
    const b = all[i];
    if (isRef(b)) {
      const bibl = [];
      for (; i < all.length && isRef(all[i]); i++) bibl.push(`<bibl xml:id="${all[i].id}">${oneLine(inline(body(all[i]), c))}</bibl>`);
      i--;
      out.push(`<listBibl>${bibl.join('')}</listBibl>`);
      continue;
    }
    const t = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? headingText(b, c) : '';
    if (t === '') {
      const s = block(b, c);
      if (s !== '') out.push(s);
      continue;
    }
    const level = levelOf(b);
    while (open.length && open.at(-1) >= level) {
      open.pop();
      out.push('</div>');
    }
    open.push(level);
    out.push(`<div${divId.has(b) ? ` xml:id="${divId.get(b)}"` : ''}><head>${t}</head>`);
  }
  for (let i = 0; i < open.length; i++) out.push('</div>');
  return join(out);
}

/**
 * The document as TEI P5: a <teiHeader> of the title, an <author> for each of meta.author's names,
 * meta.date in <publicationStmt>, a <sourceDesc> of Born digital, meta.lang as <langUsage> and xml:lang,
 * meta.tags as <keywords>; then <text><body>, each heading opening a <div> with its id as xml:id.
 * With `body: true`, only what the <body> holds, as the writer registry reads it.
 */
export function toTei(doc, { body: bodyOnly = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  // The ids written: fn-n for each note and each ref- paragraph's, then each top-level heading's own, the first of each.
  const ids = new Set([...notes.map((_, i) => `fn-${i + 1}`), ...all.filter(isRef).map((b) => b.id)]);
  const divId = new Map();
  for (const b of all) {
    const id = isMap(b) && Object.hasOwn(LEVELS, str(b.type)) ? nonblank(b.id) : '';
    if (ID.test(id) && !ids.has(id)) {
      ids.add(id);
      divId.set(b, id);
    }
  }
  const c = { depth: 0, notes, notesBlock, placed: new Set() };
  const text = sections(all, c, divId);
  if (bodyOnly) return text === '' ? '' : `${text}\n`;
  const title = isMap(doc) ? esc(oneLine(nonblank(doc.title))) : '';
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? meta.lang.trim() : '';
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => esc(oneLine(nonblank(isMap(a) ? a.name : a)))).filter(Boolean);
  const date = esc(oneLine(nonblank(meta.date)));
  const when = /^\d{4}(?:-\d\d(?:-\d\d)?)?$/.test(date) ? ` when="${date}"` : '';
  const tags = asList(meta.tags).map((t) => esc(oneLine(nonblank(t)))).filter(Boolean);
  const profile = [
    lang && `<langUsage><language ident="${lang}"/></langUsage>`,
    tags.length ? `<textClass><keywords>${tags.map((t) => `<term>${t}</term>`).join('')}</keywords></textClass>` : '',
  ].join('');
  return `${join([
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<TEI xmlns="http://www.tei-c.org/ns/1.0"${lang && ` xml:lang="${lang}"`}>`,
    '<teiHeader>',
    `<fileDesc><titleStmt>${title ? `<title>${title}</title>` : '<title/>'}${names.map((n) => `<author>${n}</author>`).join('')}</titleStmt>`,
    `<publicationStmt>${date ? `<p><date${when}>${date}</date></p>` : '<p/>'}</publicationStmt>`,
    '<sourceDesc><p>Born digital</p></sourceDesc></fileDesc>',
    profile && `<profileDesc>${profile}</profileDesc>`,
    '</teiHeader>',
    '<text><body>',
    text || '<p/>',
    '</body></text>',
    '</TEI>',
  ])}\n`;
}
