// SPDX-License-Identifier: Apache-2.0
// toTei: a PortableDoc document as a TEI P5 document, the XML libraries, archives and digital
// humanities editions and corpora take. A <teiHeader> of the title, authors, date, language and tags,
// then a <body> where each heading opens a <div> with its anchor as xml:id and a <head>; marks are
// <hi rend>, links <ref target>, images <figure>, tables <table>, lists <list>, quotes <quote>, code
// <ab type="code">, math <formula notation="TeX">, callouts <note type>, footnotes <note place="foot">
// and the references render --cite adds a <listBibl>. Any other block keeps its words as paragraphs.
// Each field is read as toDocBook reads it, so the word test holds this writer to the same words. Every
// piece of the doc's text and every attribute value goes through esc; nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutTone } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { numberText } from '../number-text.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What XML 1.0 cannot hold (control characters, a lone surrogate) is the replacement character.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text escaped for XML, in an element or an attribute: the one escape every piece of doc text goes through. */
const esc = (s) => str(s).replace(NOT_XML, '\ufffd').replace(/[&<>"]/g, (c) => ESC[c]);
// A white-space run holding a line end is one space. Each run is read once: /\s*\n\s*/ tried again from
// every space of a long run with no line end in it, and so took time squared in the run.
const oneLine = (s) => s.replace(/\s+/g, (w) => (w.includes('\n') ? ' ' : w)).trim();
// The text without its line ends at the close, walked back once; /\n+$/ took time squared in a long
// run of them that something follows.
function trimEndNewlines(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end -= 1;
  return s.slice(0, end);
}
const join = (parts) => parts.filter((p) => p !== '').join('\n');
// Inline content as one paragraph: its lines parted by <lb/>, a blank one dropped.
const lineJoin = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('<lb/>');
const para = (s) => (lineJoin(s) === '' ? '' : `<p>${lineJoin(s)}</p>`);
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map(para).join('');
const bold = (s) => (nonblank(s) ? `<p><hi rend="bold">${esc(oneLine(str(s)))}</hi></p>` : '');
// An id TEI takes as xml:id: an XML name with no colon.
const NAME = /^[\p{L}_][\p{L}\p{N}_.-]*$/u;

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in its TEI form ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const wrap = (tag, s, attrs = '') => (s.trim() === '' ? s : `<${tag}${attrs}>${s}</${tag}>`);
const REND = { bold: 'bold', strong: 'bold', italic: 'italic', em: 'italic', underline: 'underline', strike: 'strikethrough', s: 'strikethrough', strikethrough: 'strikethrough', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const hi = (rend, s) => wrap('hi', s, ` rend="${rend}"`);

// A link to a section of this doc is #its xml:id; any other safe address as it is.
// TEI reads @target as a list of addresses split at white space, and fromTei keeps none holding { } < or >:
// each of those in an address is written encoded, so a link to https://e.x/a b reads back whole, not as https://e.x/a.
const pointer = (url) => url.replace(/[\s{}<>]/g, (ch) => encodeURIComponent(ch));
// The address to link to: null when safeUrl turns it down. safeUrl reads it with each tab and line end
// dropped, so java\tscript: is still turned down; the address kept holds them, for pointer to write them
// %09, %0A and %0D. Only the spaces and controls at its two ends are cut, as fromTei trims a target.
// When a tab or line end sits in the part safeUrl judges (ht\ttps:, mail\tto:, .\t/), the address with
// them encoded would no longer pass, and a #fragment is matched to a heading with them dropped: then the
// address is the one safeUrl gives, as before, so ht\ttps://e.x/a is still a link to https://e.x/a.
// A walk in from each end, not /[\x00-\x20]+$/, which tries every run of spaces inside the address again.
function linkUrl(href) {
  const safe = safeUrl(href);
  if (safe === null || safe.startsWith('#')) return safe;
  let start = 0;
  let end = href.length;
  while (start < end && href.charCodeAt(start) <= 0x20) start++;
  while (end > start && href.charCodeAt(end - 1) <= 0x20) end--;
  const kept = href.slice(start, end);
  return safeUrl(pointer(kept)) === null ? safe : kept;
}

function ref(url, label, c) {
  if (url === null) return label;
  const id = url.startsWith('#') ? url.slice(1) : '';
  const target = c.ids.has(id) ? `#${c.ids.get(id)}` : pointer(url);
  return `<ref target="${esc(target)}">${label.trim() === '' ? esc(url) : label}</ref>`;
}

/**
 * Prose: a footnote marker [n] the doc's notes hold is a <note place="foot"> of note n in its place,
 * and a <ptr> to it where the same note's marker comes again, so a note is written once.
 */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return `<ptr target="#fn-${numberText(n)}"/>`;
      c.placed.add(n);
      return `<note place="foot" xml:id="fn-${numberText(n)}" n="${numberText(n)}">${esc(c.notes[n - 1])}</note>`;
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
    const name = markName(m);
    if (Object.hasOwn(REND, name)) wraps.push(REND[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = linkUrl(markAttr(m, 'href')); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = code ? wrap('code', esc(text)) : prose(text, c);
  for (const w of wraps) out = hi(w, out);
  return url === undefined ? out : ref(url, out, c);
}

/** Inline content as TEI, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(REND, type)) return hi(REND[type], kids());
  switch (type) {
    case 'text': return leaf(n, c, linked);
    case 'code': return wrap('code', esc(codeValue(n)));
    case 'link': return linked ? kids() : ref(linkUrl(str(n.href)), kids(true), c);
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
const headingText = (b, c) => oneLine(lineJoin(inline(body(b), c)).replaceAll('<lb/>', ' '));
// A heading inside another block, where no <div> can open: a <label>.
const label = (b, c) => wrap('label', headingText(b, c));

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (REND[str(n.type)] === 'bold' || (n.type === 'text' && asList(n.marks).some((m) => REND[markName(m)] === 'bold')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// <list rend="bulleted"> or <list rend="numbered">, each numbered item its n; a checklist's items
// rend="checked" or "unchecked"; a list of bold terms <list type="gloss">, each <label> then its <item>.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const inner = (item) => `${lineJoin(inline(itemContent(item), c))}${blocks(listChildren(item), c)}`;
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return `<list type="gloss">${items.map((it) => `<label>${esc(oneLine(inlineText(itemContent(it))))}</label><item>${blocks(it.children, c)}</item>`).join('')}</list>`;
  }
  const start = ordered && Number.isSafeInteger(b.start) ? b.start : 1;
  const attrs = (item, i) => (b.task === true ? ` rend="${isMap(item) && item.checked === true ? 'checked' : 'unchecked'}"` : ordered ? ` n="${numberText(start + i)}"` : '');
  return `<list rend="${ordered ? 'numbered' : 'bulleted'}">${items.map((item, i) => `<item${attrs(item, i)}>${inner(item)}</item>`).join('')}</list>`;
}

// <note type> of the tone (an alias as its tone): the title as its <label>, its content, then every block of its body.
function callout(b, c) {
  const title = esc(oneLine(nonblank(b.title)));
  const inner = para(inline(body(b), c)) + blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  return `<note type="${calloutTone(b.tone)}">${title && `<label>${title}</label>`}${inner || '<p/>'}</note>`;
}

// Steps: a numbered list, each step's title in bold over its blocks; a step with neither is left out.
function steps(b, c) {
  const kept = asList(b.steps).filter(isMap).filter((s) => str(s.title) !== '' || asList(itemOf(s, 'steps.steps[]', 'blocks')).length);
  const step = (s, i) => `<item n="${numberText(i + 1)}">${bold(s.title)}${blocks(asList(itemOf(s, 'steps.steps[]', 'blocks')), c)}</item>`;
  return kept.length ? `<list rend="numbered">${kept.map(step).join('')}</list>` : '';
}

// <ab type="code" subtype> of the source as written; a carriage return as &#13;, which a parser keeps.
function code(source, lang) {
  const src = trimEndNewlines(str(source));
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return `<ab type="code"${l ? ` subtype="${l}"` : ''}>${esc(src).replace(/\r/g, '&#13;')}</ab>`;
}

const formula = (tex, display = false) => `<formula notation="TeX"${display ? ' rend="display"' : ''}>${esc(tex)}</formula>`;
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : `<p>${formula(tex, b.display === true)}</p>`;
}

// <quote>, inside a <cit> with its source as a <bibl> when it has one.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = lineJoin(inline(body(b), c));
  if (t === '' && !cite) return '';
  const q = `<quote>${t}</quote>`;
  return cite ? `<cit>${q}<bibl>${esc(oneLine(cite))}</bibl></cit>` : q;
}

// A <figure>: the caption as <head>, a <graphic url> with a size in pixels, the alt as <figDesc>.
// An unsafe address is its words only.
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
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, c, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `<p><hi rend="italic">${caption}</hi></p>`]);
}

// A <table>, its caption as <head> and its head row <row role="label">.
function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, role = '') => `<row${role}>${Array.from({ length: n }, (_, j) => `<cell>${oneLine(lineJoin(inline(cellContent(r[j] ?? ''), c)).replaceAll('<lb/>', ' '))}</cell>`).join('')}</row>`;
  const cap = esc(oneLine(caption));
  return `<table rows="${numberText(cells.length + (head.length ? 1 : 0))}" cols="${numberText(n)}">${cap && `<head>${cap}</head>`}${head.length ? row(head, ' role="label"') : ''}${cells.map((r) => row(r)).join('')}</table>`;
}

// The doc's notes are <note place="foot">s at their markers; a note no marker placed, and another
// footnote block's notes, are written in place, numbered.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : `<note place="foot" n="${numberText(i + 1)}">${esc(t)}</note>`)));
}

// Another block: its plain text, escaped, each equation in it kept as an inline formula of its TeX.
const fallback = (b) => heldText(b, (text) => lines(esc(text)), (tex) => formula(tex));

const HANDLERS = {
  heading: label,
  h1: label,
  h2: label,
  h3: label,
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
  // Tabs and an expandable have no TEI form: each label or the summary in bold over its blocks.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  image: (b) => image(b),
  figure,
  table: (b, c) => table(b, c),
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

const isHeading = (b) => isMap(b) && Object.hasOwn(LEVELS, str(b.type));
// An entry of the References section render --cite adds: a paragraph whose id is ref-<key>.
const isEntry = (b) => isMap(b) && b.type === 'paragraph' && typeof b.id === 'string' && b.id.startsWith('ref-');

/** The top-level blocks: each heading opens a <div>, closing those of its level and below; a run of entries is a <listBibl>. */
function divs(all, c) {
  const out = [];
  const open = [];
  let bibl = [];
  const flush = () => {
    if (bibl.length) out.push(`<listBibl>${bibl.join('')}</listBibl>`);
    bibl = [];
  };
  for (const b of all) {
    if (isEntry(b)) {
      const t = lineJoin(inline(body(b), { ...c, notes: [] }));
      if (t !== '') bibl.push(`<bibl${c.bibl.has(b) ? ` xml:id="${c.bibl.get(b)}"` : ''}>${t}</bibl>`);
      continue;
    }
    flush();
    const t = isHeading(b) ? headingText(b, c) : '';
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
    out.push(`<div${c.divId.has(b) ? ` xml:id="${c.divId.get(b)}"` : ''}><head>${t}</head>`);
  }
  flush();
  for (let i = 0; i < open.length; i++) out.push('</div>');
  return join(out);
}

const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

/** The <teiHeader>: title, authors, date, then language and keywords when the doc has them. */
function header(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) ? esc(oneLine(nonblank(doc.title))) : '';
  // meta.author: a name, or a list of names or of { name }.
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => esc(oneLine(nonblank(isMap(a) ? a.name : a)))).filter(Boolean);
  const date = esc(oneLine(nonblank(meta.date)));
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? meta.lang.trim() : '';
  const tags = asList(meta.tags).map((t) => esc(oneLine(nonblank(t)))).filter(Boolean);
  const profile = [lang && `<langUsage><language ident="${lang}"/></langUsage>`, tags.length ? `<textClass><keywords>${tags.map((t) => `<term>${t}</term>`).join('')}</keywords></textClass>` : ''].join('');
  return join([
    '<teiHeader>',
    '<fileDesc>',
    `<titleStmt>${title ? `<title>${title}</title>` : '<title/>'}${names.map((n) => `<author>${n}</author>`).join('')}</titleStmt>`,
    `<publicationStmt>${date ? `<p><date>${date}</date></p>` : '<p>Unpublished</p>'}</publicationStmt>`,
    '<sourceDesc><p>Born digital</p></sourceDesc>',
    '</fileDesc>',
    profile && `<profileDesc>${profile}</profileDesc>`,
    '</teiHeader>',
  ]);
}

/**
 * The document as TEI P5: the TEI namespace, xml:lang from meta.lang, the <teiHeader>, then the
 * blocks in <text><body>, each top-level heading opening a <div> with its anchor (its id, else a
 * slug of its words, as the HTML renderer gives it) as xml:id where that is an XML name. `body: true`
 * writes the body's blocks alone, with no slug ids: the text, for a writer that reads only the doc's words.
 */
export function toTei(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  // The ids written: fn-n for each note, each entry's own, then each top-level heading's anchor, the first of each.
  const taken = new Set(notes.map((_, i) => `fn-${numberText(i + 1)}`));
  const bibl = new Map();
  for (const b of all) if (isEntry(b) && NAME.test(b.id) && !taken.has(b.id)) taken.add(b.id), bibl.set(b, b.id);
  const ids = new Map();
  const divId = new Map();
  // Each heading's anchor as heading-anchors.js's anchor() gives it (its id, else a slug of its words,
  // else section; -2, -3 once taken), each base's next suffix kept so a thousand alike take no square.
  const seen = new Set();
  const next = new Map();
  for (const b of all) {
    if (!isHeading(b)) continue;
    const base = (typeof b.id === 'string' ? b.id.trim() : '') || slug(inlineText(body(b))) || 'section';
    let a = base;
    for (let n = next.get(base) ?? 2; seen.has(a); n++) {
      a = `${base}-${numberText(n)}`;
      next.set(base, n + 1);
    }
    seen.add(a);
    // The bare body writes only the ids a doc gives: an id made of a heading's words is its words again.
    if (bare && !(typeof b.id === 'string' && b.id.trim())) continue;
    const id = [a, `h-${a}`].find((x) => NAME.test(x) && !taken.has(x));
    if (id === undefined) continue;
    taken.add(id);
    ids.set(a, id);
    divId.set(b, id);
  }
  for (const id of bibl.values()) ids.set(id, id);
  const c = { depth: 0, notes, notesBlock, placed: new Set(), ids, divId, bibl };
  const text = divs(all, c);
  if (bare) return text === '' ? '' : `${text}\n`;
  const main = join(['<body>', text || '<p/>', '</body>']);
  const lang = typeof meta.lang === 'string' && LANG.test(meta.lang.trim()) ? ` xml:lang="${meta.lang.trim()}"` : '';
  return `${join(['<?xml version="1.0" encoding="UTF-8"?>', `<TEI xmlns="http://www.tei-c.org/ns/1.0"${lang}>`, header(doc), '<text>', main, '</text>', '</TEI>'])}\n`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'tei', writer: '@portable-doc/text toTei', about: 'a TEI P5 document for digital editions, archives and text corpora', key: 'tei', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toTei(doc),
  },
  registry: [
    // TEI P5: XML, read raw by the keep tests. The body's blocks alone, as Zim's row writes its body: the
    // <teiHeader>'s fixed words (Born digital, Unpublished), <body> and slug ids are no words of the doc.
    { order: 209, name: 'TEI', package: '@portable-doc/text', export: 'toTei', writes: 'tei', write: (blocks) => ({ output: toTei(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a TEI reader yet, it is unread and packages/text/tei-writer.test.mjs pins the form.
const PINNED = (what) => `no TEI reader here yet: packages/text/tei-writer.test.mjs pins its ${what}`;
const UNPINNED = (what) => `no TEI reader here yet for its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  TEI: {
    anchors: { noAnchors: "no TEI reader here yet for a <div>'s xml:id; packages/text/tei-writer.test.mjs pins a heading's id and a #link to it" },
    'block-ids': { noAnchors: 'TEI writes an xml:id on a top-level heading and a references entry only; any other block with an id gets no anchor' },
    // A callout is a <note type> of its tone, an alias written as the tone it stands for.
    callouts: {
      shows: {
        read: (xml) => /<note type="([a-z]+)">/.exec(xml)?.[1],
        kinds: { info: ['info'], success: ['success'], warning: ['warning'], danger: ['danger'], neutral: ['neutral'], loss: ['loss'], peace: ['peace'] },
      },
    },
    code: { unread: PINNED('code (<ab type="code" subtype> with the language)') },
    'code-tabs': { unread: UNPINNED('code tabs (each its label in bold over an <ab type="code">)') },
    diagrams: { unread: UNPINNED('diagrams, written as their plain text in paragraphs') },
    embeds: { unread: UNPINNED('embeds, written as their plain text in paragraphs') },
    equations: { unread: PINNED('math (<formula notation="TeX">, rend="display" for a displayed one)') },
    escape: { unread: PINNED('escapes (& < > and " as entities, so { } < > in doc text stay text)') },
    expandables: { unread: UNPINNED('expandables: TEI has no folded block, so the summary is a bold paragraph over its blocks') },
    footnotes: { unread: PINNED('footnotes (a <note place="foot"> at its marker)') },
    images: { unread: PINNED('images (<figure> with <head>, <graphic url> and <figDesc>)') },
    'item-blocks': { unread: UNPINNED('lists, where a block under an item is inside its <item>') },
    'link-words': { unread: PINNED("links: a link's words inside <ref target>, with no title") },
    lists: { unread: PINNED('lists (<list rend="bulleted|numbered">, and type="gloss" with a <label> for each term)') },
    marks: { unread: PINNED('marks (<hi rend> and <code>)') },
    meta: { unread: PINNED('header (title, author, date, language and keywords in the <teiHeader>); the registry writes the body blocks alone') },
    parse: { parse: { as: 'xml fragment' } },
    quotes: { unread: PINNED('quotes (<quote>, in a <cit> with a <bibl> for its source)') },
    spans: { unread: 'a TEI table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: UNPINNED('blocks it has no form for, written as their plain text in paragraphs') },
    steps: { unread: UNPINNED('steps, written as a numbered <list>, each title in bold') },
    terminal: { unread: UNPINNED('terminal blocks (the title in bold, each code block an <ab type="code">)') },
    title: { unread: PINNED("title (the <titleStmt>'s <title>) and its language (xml:lang and <langUsage>); the registry writes the body blocks alone") },
    words: {
      listed: [
        ['tone', "a setting, written as its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a code block's subtype; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
