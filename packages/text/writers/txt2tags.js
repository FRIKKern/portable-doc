// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: a doc as txt2tags markup (.t2t), which the txt2tags tool turns into man
// pages, LaTeX and HTML sites. Its row of the render formats and its writer in the registry; the
// writer is here too. Three header lines (title, author, date; an empty first line when there is no
// title), then = to ===== headings with [anchor] for a heading's own id; **bold**, //italic//,
// __underline__, --strike-- and ``mono``; [words address] links and [src] images; - bullet, + numbered
// and : definition lists nested by indent and closed by an empty item; || head and | body table rows;
// ``` code areas; tab-indented quotes, a callout's tone in **bold** first; 20 dashes for a divider.
// Doc text goes through one escape, esc: each run of txt2tags marks (** // __ -- `` "" '' %% [ ] |,
// and = - + : % at a line's start) is wrapped in "" raw marks, so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// An address in running text, kept whole in one raw run so it reads as written; a run of marks
// anywhere (a doubled bold, italic, underline, strike, mono, raw, tagged or macro mark, a bracket or a
// bar) with the marks that join its last character, so no cluster is cut; and a title, list, comment
// or table mark where a line starts.
const RUN = /\bhttps?:\/\/[^\s"]+|(?:\*{2,}|\/{2,}|_{2,}|-{2,}|`{2,}|"{2,}|'{2,}|%{2,}|[[\]|])+[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
const LINE_MARK = /^([ \t]*)([=+\-:%|]+[\p{M}\u200c\u200d\ufe0e\ufe0f]*)/gmu;
const raw = (r) => `""${r}""`;
const starts = (s) => s.replace(LINE_MARK, (_, sp, m) => `${sp}${raw(m)}`);
/**
 * Text as txt2tags shows it as written: the one escape every word of the doc goes through. A piece
 * of a line (`whole` false) leaves its start to the line it ends up in, which para escapes.
 */
const esc = (s, whole = true) => {
  const out = str(s).replace(RUN, raw);
  return whole ? starts(out) : out;
};
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (a line opening with a space or tab is a quote), a blank one dropped.
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, n) => s.replace(/^(?=.)/gm, ' '.repeat(n));
// A mark's words may not open or close with a space: the spaces go outside it.
function wrap(mark, s) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${mark}${core}${mark}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? `**${esc(oneLine(s))}**` : '');
// An address inside [ ]: brackets, quotes and spaces percent-encoded, so it cannot end the link.
const addr = (u) => u.replace(/\[/g, '%5B').replace(/\]/g, '%5D').replace(/"/g, '%22').replace(/\s/g, '%20');

/* ── inline ── */

// [words address]; an address alone when it is its own words; a refused address is its words alone.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null || (url.startsWith('#') && !/^#[\w-]+$/.test(url))) return esc(words);
  return words === '' || words === url ? `[${esc(url, false)} ${addr(url)}]` : `[${esc(words, false)} ${addr(url)}]`;
}
// ``code`` when nothing in it would end it; else its words, escaped.
const mono = (v) => {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  return s.includes('``') || s.endsWith('`') ? esc(s, false) : `\`\`${s}\`\``;
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Superscript and subscript have no txt2tags mark: their words stay, unmarked.
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', underline: '__', u: '__', strike: '--', s: '--', strikethrough: '--', sup: '', superscript: '', sub: '', subscript: '', var: '//' };

function leaf(n, linked) {
  let value = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const marks = asList(n.marks);
  const firstLink = marks.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : code ? mono(value) : esc(value, false);
  for (const w of [...new Set(wraps)]) out = wrap(w, out);
  return out;
}

/** Inline content as txt2tags, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes), false);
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? Math.min(n, 5) : 2;
}
// = to =====, by level, [anchor] after for its own id;
// inside a list or another block txt2tags has no heading: its words in bold.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  if (c.depth > 0) return wrap('**', words);
  const id = str(b.anchor || b.id).trim();
  const eq = '='.repeat(rankOf(b));
  return `${eq} ${words} ${eq}${/^[\w-]{1,80}$/.test(id) ? `[${id}]` : ''}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// The blocks under an item, each indented past the item's mark, so txt2tags reads them as part of it.
const under = (list, c) => asList(list).map((k) => indent(block(k, { ...c, depth: c.depth + 1, item: true }), 2)).filter(Boolean);

// - or + items, nested by indent; : term over its definition; the outermost list closed by an empty item.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  let out;
  let mark = ordered ? '+' : '-';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    mark = ':';
    out = items.map((it) => [`: ${esc(oneLine(inlineText(itemContent(it))), false)}`, ...asList(it.children).map((k) => para(oneLine(inline(body(k)))))].filter((l) => l.trim() !== '').join('\n')).join('\n');
  } else {
    out = items.map((it) => {
      const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
      const words = oneLine(inline(itemContent(it)));
      return [`${mark} ${box}${words}`.trimEnd(), ...under(listChildren(it), c)].join('\n');
    }).join('\n');
  }
  return c.item ? out : `${out}\n${mark}`;
}

// Tab-indented lines: a callout's tone label and title in bold first, a quote's source last.
function quotation(parts) {
  const inside = parts.filter((p) => p !== '').join('\n');
  return inside === '' ? '' : inside.replace(/^(?=.)/gm, '\t');
}
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b))), cite ? `— ${esc(oneLine(cite), false)}` : '']);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// A ``` area, the source as written; a line of ``` alone in it gets a space before, so it cannot end the area.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  return `\`\`\`\n${src.replace(/^(```[ \t]*)$/gm, ' $1')}\n\`\`\``;
}
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : inlineMath(tex);
}

// [src]; the alt and a caption (in //italic//) under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`[${addr(url)}]`, alt && esc(alt), cap && `//${esc(cap, false)}//`]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `//${esc(cap, false)}//`]);
}

// | rows, the head's opening with ||, each cell's words escaped so a bar in them stays text.
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, open) => `${open} ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(' | ')} |`;
  return [...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));

// Another block: its plain text as paragraphs, each equation in it kept as ``mono``.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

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
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), ...asList(fieldOf(b, 'children')).map((k) => block(k, { ...c, depth: c.depth + 1 })), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...asList(fieldOf(b, 'blocks')).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b) => join(notesOf(b).map((t, i) => esc(`[${i + 1}] ${t || '—'}`))),
  divider: () => '-'.repeat(20),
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

/**
 * The document as txt2tags: its three header lines (title, author, date; an empty first line when it
 * has no title), a blank line, then the blocks. `body: true` writes the blocks alone, with no header,
 * for a writer that reads only the doc's words, each once.
 */
export function toTxt2tags(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0 })));
  if (bare) return out === '' ? '' : `${out}\n`;
  const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) || metaText(meta.title) : '';
  if (title === '') return out === '' ? '' : `\n${out}\n`;
  const header = [title, metaText(meta.author), metaText(meta.date)].map((l) => esc(l)).join('\n');
  return `${join([header, out])}\n`;
}

export const writer = {
  order: 234,
  format: {
    // Not a playground tab yet. An image is an address the txt2tags tool reads; nothing is read here.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup (.t2t), which the txt2tags tool turns into man pages, LaTeX and HTML sites', key: 'txt2tags', ending: 't2t', mcp: true, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: the body without the header lines, whose words repeat the title and meta, as Muse's row writes its body.
    { order: 214, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 't2t', write: (blocks) => ({ output: toTxt2tags(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a txt2tags reader yet, it is unread and packages/text/txt2tags-writer.test.mjs pins the form.
const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: 'no txt2tags reader here yet: a heading gets [anchor] only for its own id, which packages/text/txt2tags-writer.test.mjs pins' },
    'block-ids': { noAnchors: 'txt2tags has an anchor only for a title, so a block other than a heading carries no id' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a ``` area, a lone ``` line in the source spaced; txt2tags has no language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in **bold** over its ``` area') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a ``` area or as its plain text') },
    embeds: { unread: PINNED('links ([words address] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as ``mono``, a displayed one as its TeX in a ``` area') },
    escape: { unread: PINNED('escapes (each run of txt2tags marks in doc text inside "" raw marks)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes: txt2tags has none, so each note is [n] and its text where the footnote block stands') },
    images: { unread: PINNED('images ([src], the alt and a caption in //italic// under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are indented past its mark') },
    'link-words': { unread: PINNED("links: a link's words come before its address in [words address]") },
    lists: { unread: PINNED('lists (- and + nested by indent, : term over its definition, ☐ and ☒ boxes, an empty item closing the list)') },
    marks: { unread: PINNED('marks (**bold** //italic// __underline__ --strike-- ``mono``; sup and sub have no form)') },
    meta: { unread: PINNED('header lines (title, author, date); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (tab-indented lines, the source on a — line last)') },
    spans: { unread: 'a txt2tags table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own + list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\+ /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in **bold**, each code block in a ``` area)') },
    title: { unread: PINNED('title (the first header line); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', 'a setting txt2tags has no place for: a ``` area takes no language; the schema types it as a plain string, so the test cannot tell its kind'],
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
