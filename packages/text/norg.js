// SPDX-License-Identifier: Apache-2.0
// toNorg: a PortableDoc document as Norg, the markup of Neorg notes in Neovim.
//   @document.meta … @end      title, description, authors, categories, created and version
//   * to ******                headings by level (deeper ones as ******)
//   *b* /i/ _u_ -s- `c` ^sup^ ,sub,   marks
//   {https://…}[words] {:path:}[words] {# heading}[words]   links: an address, another doc, an anchor
//   .image src  - ~ items nested by repeat, - ( ) / - (x) tasks  > quotes nested by repeat  $ term
//   @code lang … @end  @math … @end  @table … @end  ^ footnotes  ___ dividers
// Doc text goes through esc, the one escape: { } [ ] < > | \ always, a mark character where it could
// open a mark, and a line start that would open a heading, item, quote, definition or tag, each led by
// a backslash. Every address passes safeUrl. Nothing is fetched or read; the same doc writes the same text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// The doc's notes a [n] marker may name: set for one call.
let notes = [];

const word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const MARK_CHARS = '*/_-!^,`%$&';
/**
 * Text as Norg shows it as written: { } [ ] < > | \ led by a backslash, a mark character too where
 * it could open a mark (no letter or digit before it, no space after), and a line start that would
 * open a heading, item, quote, definition, footnote, tag or delimiter.
 */
function esc(s) {
  const t = str(s);
  const out = t.replace(/[\\{}[\]<>|*/_\-!^,`%$&]/g, (c, i) => {
    if (!MARK_CHARS.includes(c)) return `\\${c}`;
    const next = t[i + 1];
    return !word(t[i - 1]) && next !== undefined && !/\s/.test(next) ? `\\${c}` : c;
  });
  return out.replace(/(^|\n)([ \t]*)(?:([*\-~$^:])(?=[*\-~$^:]*(?:[ \t]|\n|$))|([@#+.=])(?=[\p{L}\p{N}_])|(=)(?==*[ \t]*(?:\n|$)))/gu, (m, nl, sp, mark, tag, rule) => `${nl}${sp}\\${mark ?? tag ?? rule}`);
}

/** Text with each [n] after a word that names one of the doc's notes as its reference, {^ n}. */
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    out += n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '') ? `{^ ${n}}` : esc(parts[i]);
  }
  return out;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
function effect(mark, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s{}[\]<>"]/g, (c) => encodeURIComponent(c));
/** {https://…}[words] for an address, {:path:}[words] for another doc, {# heading}[words] for an anchor; the words alone for an unsafe one. */
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const w = esc(oneLine(str(words)));
  if (url === null || url === '') return w;
  let target;
  if (/^[a-z][\w+.-]*:/i.test(url)) target = urlEsc(url);
  else if (url.startsWith('#')) target = `# ${urlEsc(url.slice(1))}`;
  else {
    const [path, frag] = url.split(/#(.*)/s);
    target = `:${urlEsc(path.replace(/\.(?:json|norg)$/i, '')).replace(/:/g, '%3A')}:${frag ? `# ${urlEsc(frag)}` : ''}`;
  }
  return `{${target}}[${w || esc(url)}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { bold: '*', strong: '*', italic: '/', em: '/', underline: '_', u: '_', strike: '-', s: '-', strikethrough: '-', sup: '^', superscript: '^', sub: ',', subscript: ',' };
// Code on one line in ` `; code holding a ` is escaped text, as Norg's verbatim has no escape.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return str(v) === '' ? '' : ' ';
  return s.includes('`') ? esc(s) : `\`${s}\``;
}

function leaf(n, linked) {
  let words = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARKS, name)) wraps.push(MARKS[name]);
    else if (name === 'code') code = true;
    else if (name === 'link' && i === firstLink && !linked) href = markAttr(m, 'href');
    else if (name === 'wikilink') words = markAttr(m, 'alias') || words;
    else if (name === 'blockref') words = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') words = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') words = markAttr(m, 'fallback');
  }
  let out = href !== undefined ? link(href, words) : code ? mono(words) : text(words);
  for (const w of wraps) out = effect(w, out);
  return out;
}

/** Inline content as Norg, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (type !== 'code' && Object.hasOwn(MARKS, type)) return effect(MARKS[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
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
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
function heading(b) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'*'.repeat(levelOf(b))} ${t}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (['strong', 'bold'].includes(str(n.type)) || (n.type === 'text' && asList(n.marks).some((m) => ['strong', 'bold'].includes(markName(m)))));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => join(asList(b.items).map((it) => join([`$ ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => para(inline(body(k))))], '\n')));

// - or ~ an item, repeated for each level; a task's box ( ) or (x). An item's other blocks follow it.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && !c.list && items.every(isTerm)) return definitions(b);
  const mark = (ordered ? '~' : '-').repeat(Math.min((c.list ?? 0) + 1, 6));
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '(x) ' : '( ) ') : '';
    out.push(`${mark} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd());
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, list: nested ? (c.list ?? 0) + 1 : 0 });
      if (s !== '') out.push(nested ? s : `\n${s}\n`);
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Each line under a > more: a quote's line gets one > more, any other line its own.
const quoted = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => (/^>+ /.test(l) ? `>${l}` : `> ${l}`)).join('\n');
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return quoted(join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n'));
}
// A quote whose first line is the tone's label (and title) in bold, then the content and the body.
const callout = (b, c) => quoted(join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)], '\n'));

// A ranged tag's content as written; a line that would end it early gets a backslash.
const ranged = (head, src) => `${head}\n${src.replace(/^([ \t]*)@end\b/gm, '$1\\@end')}\n@end`;
function code(source, lang, title = '') {
  const src = str(source).replace(/^\n+/, '').replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  return join([bold(title), ranged(`@code${/^[\w+#.-]{1,40}$/.test(l) ? ` ${l}` : ''}`, src)], '\n');
}

const equation = (b) => (str(b.tex).trim() === '' ? '' : ranged('@math', str(b.tex).trim()));

// .image src, then its alt and caption as paragraphs; an unsafe address is its words alone.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = [oneLine(str(b.alt)), oneLine(str(caption))].map((s) => para(esc(s)));
  return join([url === null ? '' : `.image ${urlEsc(url)}`, ...words]);
}

// @table with a row a line, cells parted by |, and a - line under the head.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''))) || ' ').join(' | ').trim();
  return join([ranged('@table', [row(head), '-', ...cells.map(row)].join('\n')), para(esc(oneLine(str(caption))))]);
}

function figure(b, c) {
  const k = b.child;
  const cap = str(b.caption);
  if (isMap(k) && k.type === 'image') return image(k, cap);
  if (isMap(k) && k.type === 'table' && tableParts(k)) return table(k, cap);
  if (isMap(k) && k.type === 'code') return join([code(codeSource(k), fieldOf(k, 'lang'), k.filename), para(esc(oneLine(cap)))]);
  return join([isMap(k) ? blocks([k], c) : '', nonblank(cap) && effect('/', esc(oneLine(cap)))]);
}

// Each note a ^ footnote, its number the title and its text below.
const footnote = (b) => join(asList(b.notes).map((note, i) => (isMap(note) && nonblank(note.text) ? `^ ${i + 1}\n${esc(oneLine(str(note.text)))}` : '')));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in $| |$.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p)))), (tex) => (tex.includes('|$') ? esc(tex) : `$|${tex}|$`));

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
  table: (b) => table(b),
  footnote,
  divider: () => '___',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, { ...c, depth: c.depth + 1, list: LIST_TYPES.includes(type) ? c.list : 0 }));
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, c)));

// A meta value on one line: the meta block is verbatim, so nothing in it is escaped, and a value never starts a list or an object.
const metaValue = (v) => oneLine(str(v)).replace(/^([[{])/, '\\$1');
const metaList = (v) => (Array.isArray(v) ? v : [v]).map(metaValue).filter(Boolean);
function metaBlock(doc) {
  if (!isMap(doc) || Array.isArray(doc)) return '';
  const meta = isMap(doc.meta) ? doc.meta : {};
  const fields = [
    ['title', metaValue(doc.title)],
    ['description', metaValue(meta.description)],
    ['authors', metaList(meta.author ?? meta.authors)],
    ['categories', metaList(meta.tags)],
    ['created', metaValue(meta.date)],
  ].filter(([, v]) => v.length);
  if (!fields.length) return '';
  const lines = fields.map(([k, v]) => (Array.isArray(v) ? `${k}: [\n${v.map((x) => `  ${x}`).join('\n')}\n]` : `${k}: ${v}`));
  return `@document.meta\n${lines.join('\n')}\nversion: 1.1.1\n@end`;
}

/**
 * The document as a Norg note: an @document.meta block of its title and meta (when it has any), then
 * the blocks. Each [n] after a word that names one of the doc's notes is its reference {^ n}, the note
 * a ^ footnote where the doc's footnote block stands.
 */
export function toNorg(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  try {
    const written = join([metaBlock(doc), ...all.map((b) => block(b, { depth: 0, list: 0 }))]);
    return written === '' ? '' : `${written}\n`;
  } finally {
    notes = [];
  }
}
