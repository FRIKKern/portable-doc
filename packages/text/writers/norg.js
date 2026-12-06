// SPDX-License-Identifier: Apache-2.0
// render --format norg: a doc as a Neorg note, the plain-text notes Neovim users keep. Its row of the
// render formats and its writer in the registry are here, with toNorg. An @document.meta block (title,
// description, authors, categories, created, version), then * to ****** headings; *bold*, /italic/,
// _underline_, -strike-, `code`, ^sup^ and ,sub,; {https://…}[words] links, {:path:}[words] for another
// doc and {# anchor}[words] for a section; .image lines; - and ~ lists nested by repeat with ( ) and (x)
// task boxes; > quotes nested by repeat, a callout's tone in bold first; $ term over its definition;
// @code lang and @math blocks; ^ n footnotes at the end; ___ for a divider; @table rows. Doc text goes
// through one escape, esc: a \ before each brace, bracket, angle bracket, bar and backslash, before a
// mark that could open (* / _ - ! ^ , ` % $ &), and before a line's opening mark, so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A bare web address in the text stays as written, so its // and _ keep it one address.
const URL_RUN = /(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'[\]{}|\\]+/gu;
const ALWAYS = '\\{}[]<>|';
// Anything that could open Norg markup: always a brace, bracket, angle bracket, bar or backslash;
// a mark only where it could open one (after no letter, before no space).
const MARKUP = /[\\{}[\]<>|*/_\-!^,`%$&]/g;
const WORDISH = /[\p{L}\p{N}\p{M}]/u;
const LINE_MARK = /^([ \t]*)([*\-~>$^@.#+=_%&!,/`:])/gm;
const starts = (s) => s.replace(LINE_MARK, '$1\\$2');
const marks = (t) => t.replace(MARKUP, (c, i) => (ALWAYS.includes(c) || ((i === 0 || !WORDISH.test(t[i - 1])) && (i === t.length - 1 || !/\s/.test(t[i + 1]))) ? `\\${c}` : c));
/**
 * Text as Norg shows it as written: the one escape every word of the doc goes through. A piece of a
 * line (`whole` false) leaves its start to the line it ends up in, which para and a table row escape.
 */
function esc(s, whole = true) {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += marks(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  out += marks(t.slice(at));
  return whole ? starts(out) : out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function wrap(mark, s) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? `*${esc(oneLine(s))}*` : '');
// A link or image target: what would end it, and spaces, percent-encoded.
const enc = (u) => u.replace(/[{}[\]\\\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

// The doc's notes, which a [n] after a word marks: set for one call.
let notes = [];
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    out += n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '') ? `{^ ${n}}` : esc(parts[i], false);
  }
  return out;
}

/* ── inline ── */

// {https://…} for an address, {:doc:} for another doc, {# anchor} for a section, {/ file} for a file.
function target(href) {
  const url = safeUrl(href);
  if (url === null || url === '#') return null;
  if (url.startsWith('#')) return `{# ${enc(url.slice(1))}}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return `{${enc(url)}}`;
  const doc = /^(?:\.\/)?([^?#:]+)\.(?:json|norg)(?:#(.+))?$/i.exec(url);
  return doc ? `{:${enc(doc[1])}:${doc[2] ? `# ${enc(doc[2])}` : ''}}` : `{/ ${enc(url)}}`;
}
function link(href, label) {
  const words = oneLine(label);
  const to = target(href);
  if (to === null) return esc(words, false);
  return words === '' ? to : `${to}[${esc(words, false)}]`;
}
// `code` when no backtick is in it; else its words, escaped.
const mono = (v) => {
  const s = oneLine(v);
  return s === '' ? '' : s.includes('`') ? esc(s, false) : `\`${s}\``;
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: '*', strong: '*', italic: '/', em: '/', var: '/', underline: '_', u: '_', strike: '-', s: '-', strikethrough: '-', sup: '^', superscript: '^', sub: ',', subscript: ',' };

function leaf(n, linked) {
  let value = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : code ? mono(value) : text(value);
  for (const w of [...new Set(wraps)]) out = wrap(w, out);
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
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), false);
    case 'blockref': return esc(`^${str(n.anchor)}`, false);
    case 'tag': return esc(`#${str(n.name)}`, false);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '), false);
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), false);
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n), false);
    }
  }
}

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
// * to ******, by level; inside a list or another block Norg has no heading: its words in bold.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  return c.depth > 0 ? wrap('*', words) : `${'*'.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '*' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '*')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// - or ~ items, one more mark per level; ( ) and (x) boxes; $ term over its definition.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return items.map((it) => join([`$ ${esc(oneLine(inlineText(itemContent(it))), false)}`, ...asList(it.children).map((k) => para(inline(body(k))))], '\n')).join('\n');
  }
  const level = (c.list ?? 0) + 1;
  const mark = (ordered ? '~' : '-').repeat(Math.min(level, 6));
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '(x) ' : '( ) ') : '';
    const words = para(inline(itemContent(it))).replace(/\n/g, ' ');
    const kids = asList(listChildren(it)).map((k) => block(k, { ...c, depth: c.depth + 1, list: level })).filter(Boolean);
    return [`${mark} ${box}${words}`.trimEnd(), ...kids].join('\n');
  }).join('\n');
}

// Each line behind one more >: an inner quote's >> run grows, so quotes nest by repeat.
const quoted = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => (/^>+ /.test(l) ? `>${l}` : `> ${l}`)).join('\n');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quoted(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : ''], '\n'));
const callout = (b, c) => quoted(join([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))], '\n'));

// A ranged tag: @code lang or @math, the source as written but for a line that would end it.
function ranged(tag, source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : `@${tag}\n${src.replace(/^([ \t]*)@end([ \t]*)$/gm, '$1\\@end$2')}\n@end`;
}
const code = (source, lang = '') => {
  const l = str(lang).trim();
  return ranged(/^[\w+#.-]{1,40}$/.test(l) ? `code ${l}` : 'code', source);
};
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? ranged('math', tex) : mono(tex);
}

// .image src, its alt as words under it and a caption in /italic/; an unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`.image ${enc(url)}`, alt && esc(alt), cap && wrap('/', esc(cap))]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && wrap('/', esc(cap))]);
}

// @table rows, cells parted by |, a - line under the head; a caption in /italic/ under it.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => starts(Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(' | ').trim());
  const cap = oneLine(caption);
  return join([`@table\n${[...(head.length ? [row(head), '-'] : []), ...cells.map(row)].join('\n')}\n@end`, cap && wrap('/', esc(cap))]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// Each note as a ^ n footnote, its text on the line under it.
const noteLines = (list) => list.map((t, i) => `^ ${i + 1}\n${t ? esc(t) : '—'}`).join('\n\n');

// Another block: its plain text as paragraphs, each equation in it kept as `code`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, heading])),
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
  terminal: (b, c) => join([bold(b.title), ...asList(fieldOf(b, 'children')).map((k) => block(k, { ...c, depth: c.depth + 1 })), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...asList(fieldOf(b, 'blocks')).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b))),
  divider: () => '___',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+|\s+$/g, '');
  } catch {
    return '';
  }
}

const one = (v) => (typeof v === 'string' || typeof v === 'number' ? oneLine(String(v)) : '');
// A meta value: one line, or a list of them as Norg's [ … ] array, one item a line.
function metaLine(key, v) {
  const list = (Array.isArray(v) ? v : [v]).map(one).filter(Boolean);
  if (!list.length) return '';
  return Array.isArray(v) && list.length > 1 ? `${key}: [\n${list.map((x) => `  ${esc(x, false)}`).join('\n')}\n]` : `${key}: ${esc(list.join(', '), false)}`;
}

/**
 * The document as a Neorg note: its @document.meta block, a blank line, the blocks, and the footnotes
 * at the end; a bare list of blocks has no meta block. `body: true` writes the blocks and footnotes alone, with no meta block, for a writer that
 * reads only the doc's words, each once.
 */
export function toNorg(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  try {
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), noteLines(notes)]);
    const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
    const title = isMap(doc) && !Array.isArray(doc) ? one(doc.title) || one(meta.title) : '';
    const whole = !bare && isMap(doc) && !Array.isArray(doc);
    const fields = !whole ? [] : [metaLine('title', title), metaLine('description', meta.description), metaLine('authors', meta.author), metaLine('categories', meta.tags), metaLine('created', meta.date)].filter(Boolean);
    if (out === '' && !fields.length) return '';
    const head = !whole ? '' : `@document.meta\n${[...fields, 'version: 1.1.1'].join('\n')}\n@end`;
    return `${join([head, out])}\n`;
  } finally {
    notes = [];
  }
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is an address Neorg reads; nothing is read here.
    name: 'norg', writer: '@portable-doc/text toNorg', about: 'a Neorg note for Neovim, with an @document.meta block', key: 'norg', ending: 'norg', mcp: true, options: [], flags: [],
    write: (doc) => toNorg(doc),
  },
  registry: [
    // Norg: the body without the meta block, whose words repeat the title and meta, as Muse's row writes its body.
    { order: 219, name: 'Norg', package: '@portable-doc/text', export: 'toNorg', writes: 'norg', write: (blocks) => ({ output: toNorg(blocks, { body: true }) }) },
  ],
};

// Where a writers-keep test reads no Norg yet, it is unread and packages/text/norg-writer.test.mjs pins the form.
const PINNED = (what) => `the keep test reads no Norg yet: packages/text/norg-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Norg: {
    anchors: { noAnchors: 'the Norg writer writes no anchor for a heading id: a {# anchor} link names it by its slug' },
    'block-ids': { noAnchors: 'the Norg writer writes no anchor for a block id, so no {# id} link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@code lang … @end, an @end line in the source escaped)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in *bold* over its @code block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in @code or as its plain text') },
    embeds: { unread: PINNED('links ({address}[words] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as `code`, a displayed one in @math … @end') },
    escape: { unread: PINNED('escapes (a backslash before each Norg mark in doc text that could open markup)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker after a word as {^ n}, every note as a ^ n footnote at the end)') },
    images: { unread: PINNED('images (.image src, the alt as words under it, a caption in /italic/)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item follow its line') },
    'link-words': { unread: PINNED("links: a link's words are its {target}[words] second part") },
    lists: { unread: PINNED('lists (- and ~ nested by repeat, ( ) and (x) boxes, $ term over its definition)') },
    marks: { unread: PINNED('marks (*bold* /italic/ _underline_ -strike- `code` ^sup^ ,sub,)') },
    meta: { unread: PINNED('meta block (title, description, authors, categories, created, version); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (> lines nested by repeat, the source on a — line last)') },
    spans: { unread: 'a Norg @table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: { unread: PINNED("steps, written through the plain-text fallback as numbered lines, not a ~ list Norg's reader gets") },
    terminal: { unread: PINNED('terminal blocks (the title in *bold*, each code block in @code)') },
    title: { unread: PINNED('title (title: in the meta block); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as an @code block's language; the schema types it as a plain string, so the test cannot tell its kind"],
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
