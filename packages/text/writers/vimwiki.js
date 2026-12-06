// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: a doc as a VimWiki page (default syntax), to browse and edit inside Vim:
// %title and %date from the title and meta, a :tag: line from meta.tags; = to ====== headings with
// matching closers; *bold*, _italic_, ~~strike~~, ^sup^, ,,sub,, and `code`; [[url|words]] links,
// [[slug|words]] for another doc, [[#anchor|words]] in this one; {{src|alt}} images; - and 1. lists
// nested by indent, [ ] and [X] boxes; term:: definition; | tables with |---| under the head row;
// {{{lang }}} code; quotes as indented lines, a callout as one with its tone's label in bold; ----.
// Other blocks have no VimWiki form: their plain text is written as paragraphs. VimWiki has no
// escape character, so doc text goes through one escape, esc: a lone markup character (and a < that
// would open an HTML tag) goes in `code`, a doubled one ([[ ]] {{ }} ~~ ,, ::) gets a zero-width space between, and a line that would
// open a block shows its first mark in `code`. Nothing is fetched or read. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

const WORD = /[\p{L}\p{N}]/u;
const LONE = (c) => (c === '`' ? '{{{`}}}' : `\`${c}\``);
/** Doc text as VimWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s) =>
  str(s).replace(/([[\]{}~,:])\1+|<(?=[A-Za-z/!])|[`|^*_]/g, (m, run, at, all) => {
    if (run) return [...m].join('\u200b');
    // * and _ open or close a mark only beside a non-word: snake_case and a*b stay as written.
    if ((m === '*' || m === '_') && WORD.test(all[at - 1] ?? '') && WORD.test(all[at + 1] ?? '')) return m;
    return LONE(m);
  });
// A line that would open a heading, list, quote, rule, setting or tag line shows its first mark in `code`.
const OPENS = /^(?:-{4,}|[-#](?=[ \t]|$)|\d+[.)](?=[ \t]|$)|[=>%:])/;
const guard = (l) => l.replace(OPENS, (m) => `\`${m}\``);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const para = (s) => s.split('\n').map((l) => guard(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');
// Inside [[ ]] and {{ }} a | parts the target from the words: an escaped one there is a broken bar.
const inLink = (s) => s.replace(/`\|`/g, '¦');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}`]/g, (c) => encodeURIComponent(c));
const DOC = /^(?:\.\/)?([^?#:]*?)\.json(#[^\s]*)?$/i;
// [[url|words]]; another doc beside this one [[slug|words]]; a part of this doc [[#anchor|words]].
function link(href, label) {
  const words = inLink(label.trim());
  const doc = DOC.exec(str(href).trim());
  const url = doc ? `${doc[1].split('/').pop()}${doc[2] ?? ''}`.replace(/[\s|[\]{}`]/g, '') : safeUrl(href);
  if (url === null || url === '' || url === '#') return label;
  const target = doc ? url : urlEsc(url);
  return words === '' || words === esc(target) ? `[[${target}]]` : `[[${target}|${words}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '*', em: '_', s: '~~', sup: '^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// `code` on one line; code holding a ` is {{{code}}}, and holding }}} too, escaped text.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return !s.includes('`') ? `\`${s}\`` : !s.includes('}}}') ? `{{{${s}}}}` : esc(s);
}

function leaf(n, linked) {
  let text = leafValue(n);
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
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as VimWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inside = linked) => inline(asList(n.children), depth + 1, inside);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), kids(true));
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
// = Words = to ====== Words ======; a = opening or ending the words, which would part the marks, in `code`.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/^=+|=+$/g, (m) => `\`${m}\``);
  const marks = '='.repeat(levelOf(b));
  return t === '' ? '' : `${marks} ${t} ${marks}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) =>
  asList(b.items).map((it) => asList(it.children).map((k, i) => `${i ? '' : guard(esc(oneLine(inlineText(itemContent(it)))))}:: ${oneLine(inline(body(k)))}`).join('\n')).join('\n');

// One line an item: - or 1. after four spaces a level; a checklist's [ ] or [X]. An item's other blocks
// continue its line when they are one line, else follow the list on their own.
const BLOCKISH = /\n|^(?:=|\{\{\{|\||----|[-#*] |\d+[.)] )/;
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.indent === '' && items.every(isTerm)) return definitions(b);
  const out = [];
  items.forEach((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    let line = `${c.indent}${ordered ? `${i + 1}.` : '-'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const deeper = nested ? `${c.indent}    ` : '';
      const s = block(k, { ...c, depth: c.depth + 1, indent: deeper });
      if (s === '') continue;
      if (nested) {
        out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s.trim())) line += ` ${s.trim()}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').trimEnd();
}

// {{{lang on its own line, the source as written, then }}}; a source line of }}}, which would close it, a zero-width space in it.
function code(source, lang = '') {
  const src = str(source).replace(/\n+$/, '');
  const name = /^[\w+#.-]+$/.test(str(lang).trim()) ? str(lang).trim() : '';
  return src.trim() === '' ? '' : `{{{${name}\n${src.replace(/^([ \t]*\})(\}\}[ \t]*)$/gm, '$1\u200b$2')}\n}}}`;
}

// A quote: each line four spaces in; the source after a dash on the last.
const indented = (s) => s.split('\n').filter(Boolean).map((l) => `    ${l}`).join('\n');
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  return indented(join([para(inline(body(b))), cite && `— ${esc(oneLine(cite))}`], '\n'));
}
// A callout: a quote led by its tone's label (and title) in bold; the blocks of its body follow it.
const callout = (b, c) => join([indented(join([bold(calloutLabel(b)), para(inline(body(b)))], '\n')), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// {{src|alt}}; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt).replace(/[{}`|]/g, ' '));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`{{${urlEsc(url)}${alt && `|${esc(alt)}`}}}`, cap && effect('_', esc(cap))]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('_', caption)]);
}

// | a | b | rows, a |---| line after the head row; a | in a cell is {{{|}}}, which no row parts.
const cell = (x) => oneLine(inline(cellContent(x))).replace(/`\|`/g, '{{{|}}}');
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => cell(r[j] ?? '')).join(' | ')} |`;
  return [...(head.length ? [row(head), `|${Array.from({ length: n }, () => '---').join('|')}|`] : []), ...cells.map(row)].join('\n');
}

// Another block: its plain text as paragraphs, each equation in it as its TeX in `code`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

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
  code: (b) => code(codeSource(b), b.lang ?? b.language),
  // VimWiki has no math: a displayed equation is its TeX as a code block, an inline one in `code`.
  equation: (b) => (str(b.tex).trim() === '' ? '' : b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim())),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // Trimmed but for the first line's indent, which nests a list or makes a quote.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\s*\n/, '').trimEnd();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

// A setting line's value: one line, no control characters; VimWiki reads it as written, never as markup.
const setting = (v) => oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' '));
function header(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const title = setting(doc.title ?? meta.title);
  const date = setting(meta.date);
  const tags = asList(meta.tags).map((t) => str(t).replace(/[:\s]+/g, '-')).filter((t) => t !== '' && t !== '-');
  return [title && `%title ${title}`, date && `%date ${date}`, tags.length ? `:${tags.join(':')}:` : ''].filter(Boolean).join('\n');
}

/**
 * The document as a VimWiki page: %title, %date and the :tag: line, a blank line, then the blocks.
 * `body: true` leaves the header out: the blocks alone, for a writer that reads only the doc's words.
 */
export function toVimwiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0, indent: '' })));
  const page = join([bare || !isMap(doc) || Array.isArray(doc) ? '' : header(doc), out]);
  return page === '' ? '' : `${page}\n`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page to browse and edit inside Vim', key: 'vimwiki', ending: 'vimwiki', mcp: true, options: [], flags: [],
    write: (doc) => toVimwiki(doc),
  },
  registry: [
    // VimWiki: the page without its %title header, whose words are no word of the doc's, as Zim's row writes its body.
    { order: 209, name: 'VimWiki', package: '@portable-doc/text', export: 'toVimwiki', writes: 'vimwiki', write: (blocks) => ({ output: toVimwiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a VimWiki reader yet, it is unread and packages/text/vimwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no VimWiki reader here yet: packages/text/vimwiki-writer.test.mjs pins its ${what}`;
const DROPPED = (what) => `VimWiki has no ${what}: its plain text is written as paragraphs, the form dropped`;

// What each writers-keep test reads of this file's registry writer, by test: the losses it declares
// (unread, excused, ...) and how the format shows what a test checks. A test-side declaration, kept
// out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  VimWiki: {
    anchors: { noAnchors: 'VimWiki gives a heading no id of its own: [[#anchor]] names a heading by its words' },
    'block-ids': { noAnchors: 'VimWiki has no anchor for a block other than a heading' },
    callouts: { unread: PINNED('callouts (a quote led by its label in bold)') },
    code: { unread: PINNED('code ({{{lang on its own line, closed by }}})') },
    'code-tabs': { unread: DROPPED('code tabs') },
    diagrams: { unread: DROPPED('diagram') },
    embeds: { unread: DROPPED('embed') },
    equations: { unread: DROPPED('math: an equation is its TeX in `code`') },
    escape: { unread: PINNED('escapes (a lone markup character in `code`, a zero-width space in a doubled one)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: DROPPED('footnote') },
    images: { unread: PINNED('images ({{src|alt}}, the address with spaces and | encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[address|words]], with no title") },
    lists: { unread: PINNED('lists (- and 1. nested by four spaces, [ ] and [X] boxes, term:: definition; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (*bold*, _italic_, ~~strike~~, ^sup^, ,,sub,, and `code`; VimWiki has no underline)') },
    meta: { unread: PINNED('header (%title, %date and a :tag: line); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (lines four spaces in, the source after a dash)') },
    spans: { unread: 'a VimWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: DROPPED('form for such blocks') },
    steps: { form: null },
    terminal: { unread: DROPPED('terminal') },
    title: { unread: PINNED('title (the %title line); the registry writes the blocks alone, and VimWiki has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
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
