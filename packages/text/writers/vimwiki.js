// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: a doc as a VimWiki page (the default syntax), to browse and edit in Vim. Its
// row of the render formats (formats.js) and its writer in the registry (scripts/lib/writers.mjs); the
// writer is here too. %title and %date from the doc's title and meta, a :tag: line from meta.tags, then
// = to ====== headings with their closers; *bold* _italic_ ~~strike~~ ^sup^ ,,sub,, and `code`;
// [[address|words]] links, [[page|words]] for another doc (./page.json), [[#Heading]] for a section;
// {{src|alt}} images; - and 1. lists nested by indent with [ ] and [X] boxes; term:: definition for bold
// terms; | rows with a |---| line under the head; {{{lang code}}}; quotes and callouts (the tone in
// *bold* first) as indented lines; ---- for a divider. Doc text goes through one escape, esc: each run of
// VimWiki markup is put in a `code` span (a ` or a cell's | in {{{ }}}), so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { slug } from '../heading-anchors.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A run of markup anywhere, with the marks that join its last character so no cluster is cut; a run of
// ` or | alone, which a `code` span cannot hold; a list, heading, rule, setting or tag mark at a line's start.
const MARKUP = /(`+|\|+|(?:[*_^[\]{}<>$]|~~+|,,+|::+)+)[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
const LINE_MARK = /^([ \t]*)(=+|-+(?=\s|$)|#(?=\s)|%|\d+[.)](?=\s|$)|:(?=[^:\s]+:))/gm;
const WORDY = /[\p{L}\p{N}]/u;
const starts = (s) => s.replace(LINE_MARK, '$1`$2`').replace(/^(\s*)\{\{\{/gm, '$1\u200b{{{');
/**
 * Text as VimWiki shows it as written: the one escape every word of the doc goes through. A * or _
 * between two letters marks nothing and stays bare. `whole` false leaves a line's start to the line
 * the piece ends up in; `cell` writes a | as {{{|}}}, which a table row does not split at.
 */
function esc(s, { whole = true, cell = inCell } = {}) {
  const out = str(s).replace(MARKUP, (r, run, at, all) => {
    if (/^[*_]+$/.test(r) && WORDY.test(all[at - 1] ?? '') && WORDY.test(all[at + r.length] ?? '')) return r;
    return run[0] === '`' || (run[0] === '|' && cell) ? `{{{${r}}}}` : `\`${r}\``;
  });
  return whole ? starts(out) : out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, by) => s.replace(/^(?=.)/gm, by);
function wrap(mark, s) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? `*${esc(oneLine(s))}*` : '');
// An address inside [[ ]] or {{ }}: its brackets, bars and spaces percent-encoded, so it cannot end the link.
const addr = (u) => u.replace(/[[\]{}|\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

// The doc's notes, its headings' words by anchor, and whether a table cell is being written: set for one call.
let notes = [];
let headings = new Map();
let inCell = false;
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    out += n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '') ? parts[i] : esc(parts[i], { whole: false });
  }
  return out;
}

/* ── inline ── */

// The target a link names: a section of this doc by its heading's words, another doc by its page name.
// Only an address is percent-encoded: a heading's words are written as they are (none holds a | or ]).
function target(url) {
  if (url.startsWith('#')) return `#${headings.get(url.slice(1)) ?? addr(url.slice(1))}`;
  const page = /^\.\/([^?#]+)\.json(#.*)?$/.exec(url);
  if (page) return addr(page[1]) + (page[2] ? target(page[2]) : '');
  return addr(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `file:${url}`);
}
// [[target|words]]; words a link cannot hold (a | or ]) go before it, a refused address is its words alone.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null) return esc(words);
  const to = target(url);
  if (words === '' || words === url) return `[[${to}]]`;
  return /[|\]]/.test(words) ? `${esc(words)} ([[${to}]])` : `[[${to}|${esc(words)}]]`;
}
// `code` when nothing in it would end it; else {{{code}}}; else its words escaped.
function mono(v) {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  if (inCell && s.includes('|')) return esc(s, { whole: false });
  return !s.includes('`') ? `\`${s}\`` : !/[{}]/.test(s) ? `{{{${s}}}}` : esc(s, { whole: false });
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Underline has no VimWiki mark: its words stay, unmarked.
const MARK_OF = { bold: '*', strong: '*', italic: '_', em: '_', var: '_', strike: '~~', s: '~~', strikethrough: '~~', sup: '^', superscript: '^', sub: ',,', subscript: ',,', underline: '', u: '' };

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

/** Inline content as VimWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
// = to ======, by level, with the same run closing; inside a list or another block, its words in bold.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  const run = '='.repeat(rankOf(b));
  return c.depth > 0 ? wrap('*', words) : `${run} ${words} ${run}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '*' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '*')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const under = (list, c, by) => asList(list).map((k) => indent(block(k, { ...c, depth: c.depth + 1 }), by)).filter(Boolean);

// - or 1. items nested by indent, [ ] and [X] boxes in a task list.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return items.map((it) => `${esc(oneLine(inlineText(itemContent(it))))}:: ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' ')}`.trimEnd()).join('\n');
  }
  const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
  return items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    const mark = ordered ? `${start + i}.` : '-';
    const by = ' '.repeat(mark.length + 1);
    const words = indent(para(inline(itemContent(it))), by).trimStart();
    return [`${mark} ${box}${words}`.trimEnd(), ...under(listChildren(it), c, by)].join('\n');
  }).join('\n');
}

// Indented lines: a callout's tone label and title in bold first, a quote's source last.
const quotation = (parts) => indent(join(parts, '\n'), '    ');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// {{{lang … }}}; a source holding }}} would end it early, so it is written as escaped lines.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  if (src.includes('}}}')) return lines(esc(src));
  const l = str(lang).trim();
  return `{{{${/^[\w+#.-]{1,40}$/.test(l) ? l : ''}\n${src}\n}}}`;
}
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : mono(tex);
}

// {{src|alt}}; a caption in _italic_ under it; alt a link cannot hold goes under it too. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const held = alt !== '' && !/[|}]/.test(alt);
  return join([held ? `{{${addr(url)}|${esc(alt)}}}` : `{{${addr(url)}}}`, held ? '' : alt && esc(alt), cap && wrap('_', esc(cap))], '\n');
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && wrap('_', esc(cap))]);
}

// | cell | cell | rows, a |---| line under the head row, a caption in _italic_ above.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (v) => {
    inCell = true;
    try {
      return oneLine(inline(cellContent(v ?? '')));
    } finally {
      inCell = false;
    }
  };
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => cell(r[j])).join(' | ')} |`;
  const cap = oneLine(caption);
  const rule = `|${Array.from({ length: n }, () => '---').join('|')}|`;
  return join([cap && wrap('_', esc(cap)), [...(head.length ? [row(head), rule] : []), ...cells.map(row)].join('\n')]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
const noteLines = (list) => list.map((t, i) => `[${i + 1}] ${t ? esc(t, { whole: false }) : '—'}`).join('\n\n');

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
  divider: () => '----',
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

const metaText = (v) => oneLine(Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '');
// meta.tags (a list or a comma line) as one :tag:tag: line: spaces as -, a tag with other marks left out.
function tagLine(v) {
  const tags = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).filter((t) => typeof t === 'string').map((t) => t.trim().replace(/\s+/g, '-'));
  const kept = [...new Set(tags.filter((t) => /^[\p{L}\p{N}_./-]+$/u.test(t)))];
  return kept.length ? `:${kept.join(':')}:` : '';
}

/**
 * The document as a VimWiki page: %title, %date and :tag: lines, a blank line, the blocks, and the
 * footnotes' texts at the end. `body: true` writes the blocks and footnotes alone, for a writer that
 * reads only the doc's words, each once.
 */
export function toVimwiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  headings = new Map();
  try {
    for (const b of all) {
      const words = isMap(b) && HEADINGS.includes(b.type) ? oneLine(inlineText(body(b))) : '';
      const key = isMap(b) && typeof b.id === 'string' && b.id ? b.id : slug(words);
      if (words && !/[|\]]/.test(words) && !headings.has(key)) headings.set(key, words);
    }
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), noteLines(notes)]);
    const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
    const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) || metaText(meta.title) : '';
    const head = bare ? [] : [title && `%title ${esc(title, { whole: false })}`, metaText(meta.date) && `%date ${esc(metaText(meta.date), { whole: false })}`, tagLine(meta.tags)];
    const text = join([head.filter(Boolean).join('\n'), out]);
    return text === '' ? '' : `${text}\n`;
  } finally {
    notes = [];
    headings = new Map();
    inCell = false;
  }
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is an address VimWiki reads; nothing is read here.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page, to browse and edit in Vim, with %title and :tag: lines', key: 'vimwiki', ending: 'wiki', mcp: true, options: [], flags: [],
    write: (doc) => toVimwiki(doc),
  },
  registry: [
    // VimWiki: the body without %title, %date and tags, whose words repeat the title and meta, as Muse's row writes its body.
    { order: 219, name: 'VimWiki', package: '@portable-doc/text', export: 'toVimwiki', writes: 'vimwiki', write: (blocks) => ({ output: toVimwiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a VimWiki reader yet, it is unread and packages/text/vimwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no VimWiki reader here yet: packages/text/vimwiki-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  VimWiki: {
    anchors: { noAnchors: "VimWiki reaches a heading by its words, not an id: the writer writes no id, and a #link names the heading's words" },
    'block-ids': { noAnchors: 'VimWiki has no anchor for a block: only a heading is reached, by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{lang … }}}; a source holding }}} written as escaped lines)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in *bold* over its {{{ }}} block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in {{{ }}} or as its plain text') },
    embeds: { unread: PINNED('links ([[address|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as `code`, a displayed one as its TeX in {{{ }}}') },
    escape: { unread: PINNED('escapes (each run of VimWiki markup in doc text in a `code` span)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker after a word kept, every note as [n] and its text at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, a caption in _italic_ under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are its [[address|words]] second part") },
    lists: { unread: PINNED('lists (- and 1. nested by indent, [ ] and [X] boxes, term:: definition for bold terms)') },
    marks: { unread: PINNED('marks (*bold* _italic_ ~~strike~~ ^sup^ ,,sub,, `code`; underline has no form)') },
    meta: { unread: PINNED('header (%title, %date and a :tag: line); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (indented lines, the source on a — line last)') },
    spans: { unread: 'a VimWiki table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in *bold*, each code block in {{{ }}})') },
    title: { unread: PINNED('title (%title); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a {{{ block's language; the schema types it as a plain string, so the test cannot tell its kind"],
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
