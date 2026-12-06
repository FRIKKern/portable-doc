// SPDX-License-Identifier: Apache-2.0
// render --format xwiki: a doc as XWiki 2.1 syntax, to paste or import into a page of an XWiki space:
// = headings = with matching closers, ** // __ -- ## ^^ ,, marks, [[words>>url]], [[words>>slug]] for
// another doc and [[words>>||anchor="id"]] for a section, [[image:src||alt="alt"]], * and 1. lists
// nested by repeat, ; term : definition, |= and | tables, {{code language="x"}}, > quotes, a callout as
// {{info}} {{warning}} {{error}} or {{success}}, a contents block as {{toc/}}, ---- dividers. Other
// blocks keep their plain-text words as paragraphs. Doc text goes through one escape, esc: a ~ before
// each character XWiki would read as markup, so {{ and }} in it never open a macro. This file is the
// whole of the writer: its render row, its registry writer and what the writers-keep tests owe it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// In one pass: what always opens or parts markup (~ \ | [ ] { } < >), a (% or %) of parameters, a run
// of two or more of one mark character (** // __ -- ## ^^ ,, ==), and a * / _ or ^ at either end of a
// run of text, where it could join a mark this writer puts beside it.
const MARKUP = /[~\\|[\]{}<>]|\(%|%\)|([*/_\-#^,=])\1+|^[*/_^]|[*/_^]$/g;
/** Doc text as XWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s) => str(s).replace(MARKUP, (m) => m.replace(/./gs, '~$&'));
// A line that would open a heading, a list, a term, a quote or a rule shows its first character as
// written. A ** with no space after it is this writer's bold.
const atStart = (l) => l.replace(/^(?:[=;:>]|\*+(?=\s)|[*1]*1\.(?=\s)|-{4})/, '~$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph, each line guarded; XWiki breaks a line where the text does.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark hugs the words; the spaces around them stay outside.
function effect(m, s) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${m}${core}${m}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');
// A parameter's value in "", its own " and ~ (and what could close the link) escaped.
const param = (s) => `"${oneLine(str(s)).replace(/[~"[\]{}|]/g, '~$&')}"`;
const urlEsc = (u) => u.replace(/[\s|[\]{}"<>~\\]/g, (ch) => encodeURIComponent(ch));

/* ── inline ── */

// Another doc beside this one, a relative .json: its page name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// [[words>>url]], [[words>>slug]] for another doc, [[words>>||anchor="id"]] for a section of this one;
// an address safeUrl refuses is its words. The words come escaped.
function link(href, words) {
  const label = words.trim();
  const h = str(href).trim();
  const doc = DOC.exec(h);
  let to = '';
  if (doc) to = doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[^\p{L}\p{N}._ -]/gu, '').trim().replace(/\./g, '\\.');
  else if (h.startsWith('#')) {
    const id = h.slice(1).replace(/[^\p{L}\p{N}_.:-]/gu, '');
    return id === '' ? label : `[[${label}>>||anchor=${param(id)}]]`;
  } else if (safeUrl(h) !== null) to = urlEsc(safeUrl(h));
  if (to === '') return label;
  return label === '' ? `[[${to}]]` : `[[${label}>>${to}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const MARKS = { strong: '**', em: '//', u: '__', s: '--', sup: '^^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code in ## ##, escaped as any text is; a lone # at either end would join the ## round it.
function mono(v) {
  const s = oneLine(str(v));
  if (s === '') return v === '' ? '' : ' ';
  return `##${esc(s).replace(/^#(?!~?#)|(?<![#~])#$/g, '~#')}##`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  let url;
  const wraps = [];
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const name = markName(raw[i]);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(raw[i], 'href'); }
    else if (name === 'wikilink') text = markAttr(raw[i], 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(raw[i], 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(raw[i], 'name')}`;
    else if (name === 'valueref') text = markAttr(raw[i], 'fallback');
  }
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as XWiki syntax, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n])).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  if (type === 'text') return leaf(n, linked);
  if (type === 'code') return mono(codeValue(n));
  if (type === 'link') return linked ? kids() : link(str(n.href), kids(true));
  if (type === 'hardBreak' || type === 'break') return '\n';
  if (type === 'wikilink') return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
  if (type === 'blockref') return esc(`^${str(n.anchor)}`);
  if (type === 'tag') return esc(`#${str(n.name)}`);
  if (type === 'chip') return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
  if (type === 'valueref') return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
  // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
  const run = unknownRun(n);
  return run ? inline(run, depth + 1, linked) : esc(objectText(n));
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
// = Words = to ====== Words ======; a = at either end of the words, which would join the marks, is escaped.
function heading(b) {
  const t = oneLine(inline(body(b))).replace(/^=|(?<!~)=$/g, '~=');
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t} ${'='.repeat(levelOf(b))}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBold = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBold(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const terms = (items) => items.map((it) => [`; ${oneLine(esc(inlineText(itemContent(it))))}`, ...asList(it.children).map((k) => `: ${oneLine(inline(body(k)))}`)].join('\n')).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:=|\{\{|\||>|----|;|[*1]+\.? )/;
// One line an item: * a level of a bulleted list, 1 of a numbered one, a run with a 1 ending in a dot
// (* Food, then *1. bread under it); a checklist's box ☐ or ☒. An item's other blocks continue its
// line after a \\ break when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.prefix === '' && items.every(isTerm)) return terms(items);
  const prefix = `${c.prefix}${ordered ? '1' : '*'}`;
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${prefix}${prefix.includes('1') ? '.' : ''} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if ((!nested || !/^[*1]/.test(s)) && !BLOCKISH.test(s)) line += ` \\\\ ${s}`;
      else {
        // A nested list's lines follow the item; any other block follows the list's lines so far.
        const own = nested && /^[*1]/.test(s);
        out.push(line, own ? '' : `\n${s}\n`);
        line = own ? s : '';
      }
    }
    out.push(line);
  }
  return out.filter((l) => l !== '').join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The box of a callout's tone: note and tip are info, as is a tone with no box of its own. Inside it,
// the tone's label (and title) in bold, the content, then the body.
const BOX = { warning: 'warning', danger: 'error', loss: 'error', success: 'success' };
function callout(b, c) {
  const name = /^(?:note|tip)$/i.test(str(b.tone).trim()) ? 'info' : BOX[calloutTone(b.tone)] ?? 'info';
  return `{{${name}}}\n${join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n{{/${name}}}`;
}

// The source as written in {{code}}: nothing inside it is read. Source holding {{/ could close the
// macro (or one round it) early: it is written as escaped text instead.
function code(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  if (src.includes('{{/')) return src.split('\n').map((l) => atStart(esc(l))).join('\n').trim();
  const l = str(lang).trim();
  return `{{code${/^[\w+#.-]{1,40}$/.test(l) ? ` language="${l}"` : ''}}}\n${src}\n{{/code}}`;
}

// > before each line of the words, the source on the last after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return [...(t ? t.split('\n') : []), ...(cite ? [`— ${esc(oneLine(cite))}`] : [])].map((l) => `> ${l}`).join('\n');
}

// [[image:src||alt="alt"]], a caption in italics under it; an unsafe address is its words only.
function image(b, caption = '') {
  const url = str(b.src).trim() === '' ? null : safeImageUrl(str(b.src).trim());
  const [alt, cap] = [oneLine(str(b.alt)), oneLine(str(caption))];
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`[[image:${urlEsc(url)}${alt && `||alt=${param(alt)}`}]]`, cap && effect('//', esc(cap))]);
}

// |=head|=head then |cell|cell; an empty cell holds a space, and a cell's own opening = is escaped,
// as XWiki would read it as a head cell.
const cell = (x) => oneLine(inline(cellContent(x))).replace(/^=/, '~=') || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  const row = (r, mark) => Array.from({ length: n }, (_, j) => `${mark}${cell(r[j] ?? '')}`).join('');
  return n === 0 ? '' : [...(head.length ? [row(head, '|=')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

// {{toc/}}, which XWiki fills from the page's headings; a contents block that lists its own entries
// keeps them, a link to each section, nested by level.
function toc(b) {
  const items = asList(b.items).filter((it) => isMap(it) && nonblank(it.text));
  if (!items.length) return '{{toc/}}';
  const levels = items.map((it) => (Number.isSafeInteger(it.level) && it.level >= 1 && it.level <= 6 ? it.level : 1));
  const top = levels.reduce((m, l) => (l < m ? l : m), 6);
  const mark = b.numbered === true ? '1' : '*';
  return items.map((it, i) => `${mark.repeat(levels[i] - top + 1)}${mark === '1' ? '.' : ''} ${link(`#${str(it.anchor)}`, esc(oneLine(str(it.text))))}`).join('\n');
}

// Any other block: its plain text as paragraphs, each equation in it kept as its TeX in ## ##.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  image: (b) => image(b),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', nonblank(b.caption) && effect('//', esc(oneLine(str(b.caption))))])),
  table,
  toc,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    return (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/** The document as XWiki 2.1 syntax: the title as a bold lead line (the page's own title is set in XWiki), then the blocks. */
export function toXWiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const out = join([bold(named), ...all.map((b) => block(b, { depth: 0, prefix: '' }))]);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 237,
  format: {
    // Not a playground tab yet.
    name: 'xwiki', writer: '@portable-doc/text toXWiki', about: 'XWiki 2.1 syntax, to paste or import into a page of an XWiki space', key: 'xwiki', ending: 'xwiki', mcp: true, options: [], flags: [],
    write: (doc) => toXWiki(doc),
  },
  registry: [
    // XWiki 2.1: its ~ escapes part markup, never words; {{ in doc text never opens a macro.
    { order: 217, name: 'XWiki', package: '@portable-doc/text', export: 'toXWiki', writes: 'xwiki', write: (blocks) => ({ output: toXWiki(blocks) }) },
  ],
};

// Where no writers-keep test has an XWiki reader yet, it is unread and packages/text/xwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no XWiki reader here yet: packages/text/xwiki-writer.test.mjs pins its ${what}`;
const SETTING = 'a setting; the schema types it as a plain string, so the test cannot tell its kind';

// What each writers-keep test reads of this file's registry writer, by test: the losses it declares
// and how XWiki shows what a test checks. Test-side: render, MCP and the playground read only `writer`.
export const keeps = {
  XWiki: {
    anchors: { noAnchors: "XWiki gives each heading an id of its own (H and its words): a #link is written as [[words>>||anchor=\"id\"]] with the doc's id, which no heading carries" },
    'block-ids': { noAnchors: 'XWiki 2.1 as written here sets no id on a block: a link names a page or an XWiki heading id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{code language="x"}} … {{/code}}; source holding {{/ is written as escaped text)') },
    'code-tabs': { unread: PINNED('code, where code tabs have no XWiki form and keep their words as paragraphs') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a {{code}} block or as its plain text') },
    embeds: { unread: PINNED('links ([[words>>https://…]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, written here with no macro: an equation's TeX in ## ##") },
    escape: { unread: PINNED('escapes (a ~ before each character XWiki would read as markup, so {{ never opens a macro)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes, which have no XWiki form here and keep their words as paragraphs') },
    images: { unread: PINNED('images ([[image:src||alt="alt"]], the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[words>>target]], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by repeat, ☐ and ☒ boxes, ; and : for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ -- ^^ ,, and ##code##)') },
    meta: { noPlace: "an XWiki page's history holds who wrote it and when; its syntax has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> before each line, the source on the last after a dash)') },
    spans: { unread: 'an XWiki 2.1 table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"]],
      form: /^1+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks, which have no XWiki form and keep their words as paragraphs') },
    title: { unread: PINNED('title (a bold lead line; the page title is set in XWiki); XWiki syntax has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', SETTING],
        ['mode', SETTING],
        ['role', SETTING],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
