// SPDX-License-Identifier: Apache-2.0
// render --format pmwiki: a doc as PmWiki page text, to paste into a school, club or project wiki.
// Its row of the render formats and its writer in the registry; the writer is here too. (:title:)
// from the doc's title, then ! to !!!!!! headings; '''bold''', ''italic'', @@code@@, {+underline+},
// {-strike-}, '^sup^' and '_sub_'; [[address | words]] links and [[slug | words]] for another doc;
// Attach:name for a local image and the address for a remote one, its alt in a ''caption'' line under
// it; * and # lists nested by repeat; :term:definition; || tables with ||! head cells; [@ … @] code;
// -> lines for quotes; >>tone<< … >><< for callouts; ---- for a divider. Doc text goes through one
// escape, esc: each run of PmWiki markup in it is wrapped in [= =], so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Markup anywhere in a line ({ } < > | % ~ \ `, '' and @@, a bracket, =, ' or @ at a piece's edge, an
// entity, a directive's (: :), a bracket that opens or ends [[ [= [@ [+ [-), and a mark at a line's
// start (! * # : -> -< ----), with the marks that join a run's last character, so no cluster is cut.
const MARKUP = /(?:[{}<>|%~\\`]|''+|@@+|^[\]=@']+|[[=@']+$|&(?=#?\w+;)|\(:|:\)|\[[[=@+-]|[\]=@+-]\])+[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
const LINE_MARK = /^([!*#:]+|-+[<>]|-{4,})/gm;
// [= =] ends at the first =]: a run holding one is cut there into two.
const keep = (r) => r.split(/(?<==)(?=\])/).map((x) => `[=${x}=]`).join('');
const starts = (s) => s.replace(LINE_MARK, (m) => keep(m));
/** Text as PmWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s, whole = true) => {
  const out = str(s).replace(MARKUP, keep);
  return whole ? starts(out) : out;
};
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
// Written inline markup on one line: a forced break (\\ at a line's end) becomes a space.
const flat = (s) => oneLine(str(s).replace(/\\\\\n/g, ' '));
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (a line opening with a space is preformatted), a blank one dropped.
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function wrap([open, close], s) {
  const core = s.trim();
  if (!open || core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const BOLD = ["'''", "'''"];
const bold = (s) => (nonblank(s) ? wrap(BOLD, esc(oneLine(s))) : '');
// An address as one word PmWiki reads to its end: a space, quote, bracket or bar percent-encoded.
const addr = (u) => u.replace(/[\s"'<>{}|\\^`()[\]]/gu, (c) => (c.charCodeAt(0) < 128 ? `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(c)));
// A page name: letters, digits, spaces and . _ / # - only.
const slug = (s) => oneLine(str(s).replace(/[^\p{L}\p{N} ._/#-]+/gu, ' '));

/* ── inline ── */

function docLink(page, label) {
  const words = oneLine(label);
  if (page === '') return esc(words);
  return words === '' || words === page ? `[[${page}]]` : `[[${page} | ${esc(words)}]]`;
}
// [[address | words]]; a section of this doc or a refused address is its words alone; ./other.json is the doc other.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null || /^[#?]/.test(url)) return esc(words);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return docLink(slug(url.replace(/[?#].*$/s, '').split('/').pop().replace(/\..*$/s, '')), words);
  return words === '' || words === url ? `[[${addr(url)}]]` : `[[${addr(url)} | ${esc(words)}]]`;
}
const mono = (v) => {
  const s = oneLine(v);
  return s === '' ? (v === '' ? '' : ' ') : `@@${esc(s, false)}@@`;
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const ITALIC = ["''", "''"], UNDER = ['{+', '+}'], STRIKE = ['{-', '-}'], SUP = ["'^", "^'"], SUB = ["'_", "_'"];
const MARK_OF = { bold: BOLD, strong: BOLD, italic: ITALIC, em: ITALIC, var: ITALIC, underline: UNDER, u: UNDER, strike: STRIKE, s: STRIKE, strikethrough: STRIKE, sup: SUP, superscript: SUP, sub: SUB, subscript: SUB };

function leaf(n, linked) {
  let value = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  let page;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') { value = markAttr(m, 'alias') || value; if (!linked) page = slug(markAttr(m, 'target')); }
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : page !== undefined ? docLink(page, value) : code ? mono(value) : esc(value, false);
  for (const w of [...new Set(wraps)]) out = wrap(w, out);
  return out;
}

/** Inline content as PmWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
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
    case 'hardBreak': case 'break': return '\\\\\n';
    case 'wikilink': {
      const words = (str(n.alias) || inlineText(n.children) || str(n.target)).trim();
      return linked ? esc(words, false) : docLink(slug(n.target), words);
    }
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

const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
// ! to !!!!!!, by level; inside another block, its words in bold.
function heading(b, c) {
  const words = flat(inline(body(b)));
  if (words === '') return '';
  return c.depth > 0 ? wrap(BOLD, words) : `${'!'.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// A colon in a term would end it.
const term = (s) => oneLine(s).split(':').map((x) => esc(x, false)).join('[=:=]');

// * or # items, nested by repeating the marks; a block under an item continues it on a \\ line.
function list(b, c, ordered, marks = '') {
  const items = asList(b.items);
  if (!items.length) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return items.map((it) => `:${term(inlineText(itemContent(it)))}:${asList(it.children).map((k) => flat(inline(body(k)))).join(' ')}`.trimEnd()).join('\n');
  }
  const mark = marks + (ordered ? '#' : '*');
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = para(inline(itemContent(it))).replace(/(?<!\\\\)\n/g, ' ');
    const out = [`${mark} ${box}${words}`.trimEnd()];
    for (const k of asList(listChildren(it))) {
      const kid = { ...c, depth: c.depth + 1 };
      if (isMap(k) && LIST_TYPES.includes(str(k.type))) out.push(list(k, kid, k.ordered === true || k.type === 'ordered-list' || k.type === 'numbered_list', mark));
      else {
        const more = flat(block(k, kid));
        if (more) out[out.length - 1] += `\\\\\n${starts(more)}`;
      }
    }
    return out.filter(Boolean).join('\n');
  }).join('\n');
}

// -> before each line; a quote's source on a — line last.
const indented = (s) => s.split('\n').filter((l) => l.trim() !== '').map((l) => `->${l.trim()}`).join('\n');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => indented(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite), false)}` : ''], '\n'));
// >>tone<< … >><< (a class the wiki's skin may style), the label and title in bold first; at the top and in
// another callout's body (so a callout shows the same there as alone), else without the wrapper.
function callout(b, c) {
  const inside = join([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1, inCallout: true }))]);
  return inside === '' || (c.depth > 0 && c.inCallout !== true) ? inside : `>>${calloutTone(b.tone)}<<\n${inside}\n>><<`;
}

// [@ … @], the source as written but for a @] that would end it, spaced; PmWiki's code has no language.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : `[@\n${src.replace(/@\]/g, '@ ]')}\n@]`;
}
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : inlineMath(tex);
}

// Attach:name for a local file (its name, characters an upload name refuses dropped), the address for a
// remote one; the alt, then a caption, each in a ''caption'' line under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const remote = url !== null && /^[a-z][a-z0-9+.-]*:/i.test(url);
  const name = url === null || remote ? '' : url.replace(/[?#].*$/s, '').split('/').pop().replace(/[^\w.-]+/g, '');
  const words = [oneLine(b.alt), oneLine(caption)].filter(Boolean);
  if (!remote && name.replace(/\./g, '') === '') return lines(esc(words.join('\n\n')));
  return [remote ? addr(url) : `Attach:${name}`, ...words.map((w) => wrap(ITALIC, esc(w, false)))].join('\\\\\n');
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && wrap(ITALIC, esc(cap, false))]);
}

// || border=1, then a row a line: ||!cell for a head cell, ||cell for a body one; a caption in a ''caption'' line under it.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  // A body cell opening with ! would be a head cell.
  const cell = (x) => flat(inline(cellContent(x ?? ''))).replace(/^!/, '[=!=]');
  const row = (r, h) => `${Array.from({ length: n }, (_, j) => `||${h}${cell(r[j])} `).join('')}||`;
  const cap = oneLine(caption);
  return [`|| border=1`, ...(head.length ? [row(head, '!')] : []), ...cells.map((r) => row(r, '')), ...(cap ? [wrap(ITALIC, esc(cap, false))] : [])].join('\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as @@code@@.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);
const kids = (list, c) => asList(list).map((k) => block(k, { ...c, depth: c.depth + 1 }));

const HANDLERS = {
  ...Object.fromEntries(['heading', 'h1', 'h2', 'h3'].map((t) => [t, heading])),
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
  terminal: (b, c) => join([bold(b.title), ...kids(fieldOf(b, 'children'), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...kids(fieldOf(b, 'blocks'), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...kids(t.blocks, c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b) => join(asList(b.notes).map((note, i) => esc(`[${i + 1}] ${(isMap(note) && oneLine(note.text)) || '—'}`))),
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // Only a callout right in a callout's body is wrapped; the blocks under another block are not.
    const here = c.inCallout === true && type !== 'callout' ? { ...c, inCallout: false } : c;
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, here).replace(/^\n+|\s+$/g, '');
  } catch {
    return '';
  }
}

/**
 * The document as PmWiki page text: (:title:) from its title, a blank line, the blocks. `body: true`
 * writes the blocks alone, with no title, for a writer that reads only the doc's words, each once.
 */
export function toPmWiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const c = { depth: 0 };
  const out = join(all.map((b) => block(b, c)));
  const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = bare || !isMap(doc) || Array.isArray(doc) ? '' : oneLine(doc.title) || (typeof meta.title === 'string' ? oneLine(meta.title) : '');
  const text = join([title && `(:title ${esc(title, false)}:)`, out]);
  return text === '' ? '' : `${text}\n`;
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is a name or an address the wiki reads; nothing is read here.
    name: 'pmwiki', writer: '@portable-doc/text toPmWiki', about: 'PmWiki page text, with a (:title:) line, to paste into a PmWiki site', key: 'pmwiki', ending: 'pmwiki', mcp: true, options: [], flags: [],
    write: (doc) => toPmWiki(doc),
  },
  registry: [
    // PmWiki: the body without (:title:), whose words repeat the title, as Muse's row writes its body.
    { order: 219, name: 'PmWiki', package: '@portable-doc/text', export: 'toPmWiki', writes: 'pmwiki', write: (blocks) => ({ output: toPmWiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a PmWiki reader yet, it is unread and packages/text/pmwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no PmWiki reader here yet: packages/text/pmwiki-writer.test.mjs pins its ${what}`;
const SETTING = 'a setting; the schema types it as a plain string, so the test cannot tell its kind';

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  PmWiki: {
    anchors: { noAnchors: 'the PmWiki writer writes no [[#anchor]]: a #link is its words alone' },
    'block-ids': { noAnchors: 'the PmWiki writer writes no [[#anchor]] for a block, so no link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ([@ … @] blocks, a @] in the source spaced, no language)') },
    'code-tabs': { unread: PINNED("code, where each code tab is its label in '''bold''' over its [@ … @] block") },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in [@ … @] or as its plain text') },
    embeds: { unread: PINNED('links ([[address | words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as @@code@@, a displayed one as its TeX in [@ … @]') },
    escape: { unread: PINNED('escapes (each run of PmWiki markup in doc text inside [= =])') },
    expandables: { marks: { mark: /^'''(.+)'''$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker as written, every note as [n] and its text where the footnote block is)') },
    images: { unread: PINNED("images (Attach:name or the address, the alt in a ''caption'' line under it)") },
    'item-blocks': { unread: PINNED('lists, where a block under an item continues it on a \\\\ line') },
    'link-words': { unread: PINNED("links: a link's words are its [[address | words]] second part") },
    lists: { unread: PINNED('lists (* and # nested by repeat, ☐ and ☒ boxes, :term:definition for bold terms; no start number)') },
    marks: { unread: PINNED("marks ('''bold''' ''italic'' @@code@@ {+underline+} {-strike-} '^sup^' '_sub_')") },
    meta: { unread: PINNED('title as (:title:); author, date and lang have no place in a page, and the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (-> lines, the source on a — line last)') },
    spans: { unread: 'a PmWiki simple table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own # list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED("terminal blocks (the title in '''bold''', each code block in [@ … @])") },
    title: { unread: PINNED('title ((:title:)); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, not written: PmWiki's [@ @] code has no language; the schema types it as a plain string, so the test cannot tell its kind"],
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
