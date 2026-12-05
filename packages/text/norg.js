// SPDX-License-Identifier: Apache-2.0
// toNorg: a PortableDoc document as a Neorg .norg note, for Neovim. An @document.meta block (title,
// description, authors, categories, created, version), then Norg: * to ****** headings, *bold* /italic/
// _underline_ -strike- `code` ^sup^ ,sub, marks, {https://…}[words], {:doc:}[words] and {# anchor}[words]
// links, .image lines, - and ~ lists nested by repeat with ( ) and (x) tasks, > quotes nested by repeat,
// $ terms, @code / @math / @table ranged tags, a callout as a quote led by its tone in bold, ___
// dividers and the notes as ^ footnotes at the end. Each field is read as the plain-text writer reads
// it, as toTid does. Doc text goes through one escape, esc: a character Norg could read as markup gets
// a \ before it. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// Always markup: links, anchors, verbatim, free-form edges, the escape itself.
const ALWAYS = /[\\{}[\]<>`|]/;
// Attached modifiers (marks, spoiler, null, math, variable): escaped where one could open or close a span.
const ATTACHED = /[*/_\-!^,%$&]/;
const EDGE = /[\s\p{P}\p{S}]/u;
/** Text as Norg shows it as written: the one escape every word of the doc goes through. */
function esc(s) {
  const t = str(s);
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    const prev = t[i - 1];
    const next = t[i + 1];
    const opens = (prev === undefined || EDGE.test(prev)) && (next === undefined || !/\s/.test(next));
    const closes = (prev === undefined || !/\s/.test(prev)) && (next === undefined || EDGE.test(next));
    // A comma closes only a ,sub, opened before it: escaping each one after a word would be noise.
    const mark = ATTACHED.test(ch) && (opens || (closes && ch !== ','));
    // A ~ ending a line would join it to the next.
    out += ALWAYS.test(ch) || mark || (ch === '~' && (next === undefined || next === '\n')) ? `\\${ch}` : ch;
  }
  return out;
}
// A line that would open a heading, list, quote, tag, term or rule shows its first character as written.
const atStart = (l) => l.replace(/^(\s*)([*\-~>$^:%@|=.#+_&!])/, '$1\\$2');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');
const italic = (s) => (nonblank(s) ? effect('/', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const target = (s) => s.replace(/[\s{}[\]\\]/g, (ch) => encodeURIComponent(ch));
// A #link names a heading by its words in Norg: each heading of the doc being written, by its id and
// by a slug of its words. Set by toNorg for one synchronous write.
let headings = new Map();
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const headingOf = (id) => oneLine(headings.get(id) ?? id.replace(/-/g, ' ')).replace(/[{}[\]\\]/g, '');
// Another doc beside this one, a relative .json: its path, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// {https://…}[words] for an address, {:path:}[words] for another doc, {# anchor}[words] for a section
// of this one; a refused address is its words.
function link(href, label) {
  const words = esc(oneLine(str(label)));
  const h = str(href).trim();
  const doc = DOC.exec(h);
  const url = doc ? null : safeUrl(h);
  const to = doc
    ? `:${doc[1].replace(/\.json$/i, '').replace(/[{}[\]:\\]/g, '')}:`
    : url === null ? '' : url.startsWith('#') ? `# ${headingOf(url.slice(1))}` : target(url);
  if (to === '' || to === '# ' || to === '::') return words;
  return words === '' ? `{${to}}` : `{${to}}[${words}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '*', em: '/', u: '_', s: '-', sup: '^', sub: ',' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code on one line in ` `; code holding a backtick is escaped text, as verbatim has no escape.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('`') ? esc(s) : `\`${s}\``;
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
  let out = url !== undefined ? link(url, text) : code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return out;
}

// A mark inside a word (x^2^, H,2,O) opens and closes only with Norg's link modifier : beside it.
const WORD_END = /[\p{L}\p{N}]$/u;
const MARK_END = /(?<!\\)[*/_\-^,`$]$/;
function glue(a, b) {
  const mid = (WORD_END.test(a) && /^[*/_\-^,`$]/.test(b)) || (MARK_END.test(a) && /^[\p{L}\p{N}]/u.test(b)) ? ':' : '';
  return a + mid + b;
}

/** Inline content as Norg, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).reduce(glue, '');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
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
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'*'.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => [`$ ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => para(inline(body(k))))].join('\n')).join('\n\n');

// One line an item, - or ~ repeated for each level, ( ) or (x) for a task. An item's other blocks
// follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.level === 0 && items.every(isTerm)) return definitions(b);
  const prefix = (ordered ? '~' : '-').repeat(Math.min(c.level + 1, 6));
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '(x) ' : '( ) ') : '';
    const words = oneLine(inline(itemContent(it)));
    out.push(`${prefix} ${box}${atStart(words)}`.trimEnd());
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s !== '') out.push(nested ? s : `\n${s}\n`);
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Each line led by >; a line already quoted gets one more >, so a quote in a callout reads >>.
const quoted = (s) => s.split('\n').filter(Boolean).map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`)).join('\n');
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const all = join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']);
  return all === '' ? '' : quoted(all);
}

function callout(b, c) {
  const all = join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return all === '' ? '' : quoted(all);
}

// A ranged tag; a line of the body that would end it early gets a \ before its @end.
function ranged(tag, source) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  return `${tag}\n${src.replace(/^(\s*)@end\b/gm, '$1\\@end')}\n@end`;
}
const code = (source, lang = '') => ranged(`@code${/^[\w+#.-]{1,40}$/.test(str(lang).trim()) ? ` ${str(lang).trim()}` : ''}`, source);
const inlineMath = (tex) => (str(tex).includes('$') ? mono(tex) : `$${oneLine(str(tex))}$`);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? ranged('@math', tex) : inlineMath(tex);
}

// .image src, then its alt and caption in italics; an unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = [italic(b.alt), italic(caption)];
  return url === null ? join(words) : join([`.image ${target(url)}`, ...words]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  return join([isMap(b.child) ? blocks([b.child], c) : '', italic(b.caption)]);
}

// @table, a row a line with | between cells, a - line under the head; the caption in italics below.
const cell = (x) => oneLine(inline(cellContent(x)));
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => atStart(Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ').trim());
  const rows = [...(head.length ? [row(head), '-'] : []), ...cells.map(row)];
  return join([`@table\n${rows.join('\n')}\n@end`, italic(caption)]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t, i) => `^ ${i + 1}\n${t ? para(esc(t)) : '—'}`).join('\n\n') : '');
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// A block with no Norg form: its plain text as paragraphs, each equation in it kept as $tex$.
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
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '___',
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

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/* ── meta ── */

// A meta value on one line, with nothing that could end the block or open a list or object.
const field = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' ')).replace(/^@end\b/, '\\@end').replace(/^[[{]/, '\\$&');
const many = (list) => (list.length === 0 ? '' : `[\n${list.map((v) => `  ${v}\n`).join('')}]`);
function metaBlock(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => field(isMap(a) ? a.name : a)).filter(Boolean);
  const date = /^\d{4}-\d{2}-\d{2}/.exec(str(meta.date).trim());
  const fields = [
    ['title', isMap(doc) ? field(doc.title) : ''],
    ['description', field(meta.description)],
    ['authors', names.length > 1 ? many(names) : names[0] ?? ''],
    ['categories', many(asList(meta.tags).map(field).filter(Boolean))],
    ['created', date ? date[0] : ''],
    ['version', '1.1.1'],
  ];
  return `@document.meta\n${fields.filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}\n`).join('')}@end\n`;
}

/**
 * The document as a .norg note: the meta block, a blank line, then the blocks in Norg and the doc's
 * footnotes as ^ footnotes. `body: true` leaves the meta block out: the text alone, for a writer
 * that reads only the doc's words.
 */
export function toNorg(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, level: 0, notesBlock };
  const before = headings;
  headings = new Map();
  for (const b of all) {
    if (!isMap(b) || !(b.type === 'heading' || Object.hasOwn(LEVELS, str(b.type)))) continue;
    const words = oneLine(inlineText(body(b)));
    if (words === '') continue;
    if (!headings.has(slug(words))) headings.set(slug(words), words);
    if (nonblank(b.id)) headings.set(nonblank(b.id), words);
  }
  let out;
  try {
    out = join([...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  } finally {
    headings = before;
  }
  const text = out === '' ? '' : `${out}\n`;
  return bare ? text : `${metaBlock(Array.isArray(doc) ? {} : doc)}\n${text}`;
}
