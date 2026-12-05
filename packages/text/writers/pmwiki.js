// SPDX-License-Identifier: Apache-2.0
// render --format pmwiki: a PortableDoc document as PmWiki page text, to paste into a school, club or
// project wiki. (:title:) from the doc's title, then ! to !!!!!! headings, ''' '' @@ {+ +} {- -} '^ ^'
// and '_ _' marks, [[address | words]] links (another doc by its name), Attach:name for a local image
// and the address for a remote one with the alt in a following ''line'', * and # lists nested by
// repeat, : term : definition lists, || tables with ||! head cells, [@ @] code, -> quotes, a callout
// as a >>tone<< … >><< block and ---- dividers. Each field is read as the TiddlyWiki writer (tid.js)
// reads it; a block with no form keeps its words as paragraphs. Doc text goes through one escape, esc:
// a run PmWiki could read as markup is wrapped in [= =], which shows it as written. Nothing is fetched.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// What PmWiki may read as markup: & < > { } [ ] | \ ~ $ % @ ^ (links, keeps, styles, variables,
// directives, tables, code, signatures), two quotes or a quote by + - ^ _ (marks), two or more dashes,
// a ( before a :, a : after a letter (Attach: and InterMap links), and a quote at either end of a run.
const MARKUP = /[&<>{}[\]|\\~$%@^]+|'{2,}|'[+\-_]|[+\-_]'|-{2,}|\((?=:)|(?<=\p{L}):(?=\S)|^'|'$/gu;
const escRun = (s) => s.replace(MARKUP, (m) => `[=${m}=]`);
// A web address in text stays as written, so the wiki links it.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|`~\\^@%$]+/g;
/** Text as PmWiki shows it as written: the one escape every word of the doc goes through. */
function esc(s) {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
}
// A line that would open a heading, a list, a definition or a table shows its first character as written.
const atStart = (l) => l.replace(/^[!*#:|]/, (ch) => `[=${ch}=]`);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped, \\ breaking them.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join(' \\\\\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect("'''", esc(oneLine(str(s)))) : '');
const italic = (s) => (nonblank(s) ? effect("''", esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}"<>`~\\']/g, (ch) => encodeURIComponent(ch));
// Another doc beside this one, a relative .json: its name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// [[target | words]]: another doc by its name, an address as is; a section of this doc or a refused address is its words.
function link(href, label) {
  const words = oneLine(str(label));
  const doc = DOC.exec(str(href).trim());
  const url = doc ? null : safeUrl(href);
  const to = doc ? doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, ' ').trim() : url === null || url.startsWith('#') ? '' : urlEsc(url);
  if (to === '') return esc(words);
  return words === '' || words === to ? `[[${to}]]` : `[[${to} | ${esc(words)}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ["'''"], em: ["''"], u: ['{+', '+}'], s: ['{-', '-}'], sup: ["'^", "^'"], sub: ["'_", "_'"] };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const mark = (name, s) => {
  const [open, close = open] = MARKS[name];
  return effect(open, s, close);
};
// Inline code on one line in @@ @@, its text escaped, as PmWiki reads markup inside @@ too.
const mono = (v) => (oneLine(str(v)) === '' ? (v === '' ? '' : ' ') : `@@${esc(oneLine(str(v)))}@@`);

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
  for (const w of wraps) out = mark(w, out);
  return out;
}

/** Inline content as PmWiki text, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return mark(MARK_OF[type], kids());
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
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const heading = (b) => {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${'!'.repeat(levelOf(b))} ${t}`;
};

// A list whose every item is a bold term over paragraphs, as importers write a definition list:
// : term : definition, a term's : escaped, more than one paragraph broken by [[<<]].
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === 'strong' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === 'strong')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const definitions = (b) => asList(b.items).map((it) => `: ${oneLine(inlineText(itemContent(it))).split(':').map(esc).join('[=:=]')} : ${asList(it.children).map((k) => oneLine(inline(body(k)))).join(' [[<<]] ')}`).join('\n');

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:!|\[@|\|\||----|->|>>|[*#:]+ )/;
// One line an item, * or # for each level; a checklist's box ☐ or ☒. An item's other blocks
// continue its line after a [[<<]] when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && c.prefix === '' && items.every(isTerm)) return definitions(b);
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const out = [];
  for (const it of items) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${prefix} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*#]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` [[<<]] ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// A >>tone<< block: the tone's label (and title) in bold, the content, then the body, closed by >><<.
function callout(b, c) {
  const tone = str(b.tone).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'note';
  return `>>${tone}<<\n${join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)])}\n>><<`;
}

// [@ … @], the source as written: PmWiki has no language for it, and a @] inside gets a space so it cannot end the block.
function code(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : `[@\n${src.replace(/@\]/g, '@ ]')}\n@]`;
}
// PmWiki's core has no math: a displayed equation is its TeX as code, an inline one in @@ @@.
const equation = (b) => (str(b.tex).trim() === '' ? '' : b.display === true ? code(str(b.tex).trim()) : mono(str(b.tex).trim()));

// -> before each line, the source on a last -> line.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = inline(body(b)).split('\n').map((l) => atStart(l.trim())).filter(Boolean);
  if (!t.length && !cite) return '';
  return [...t, ...(cite ? [`— ${esc(oneLine(cite))}`] : [])].map((l) => `->${l}`).join('\n');
}

// Attach:name for a file beside the doc (its file name, a character PmWiki's names refuse as _), the address for a
// remote one; the alt, then a caption, each in '' on a line of its own. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const under = [italic(oneLine(str(b.alt))), italic(oneLine(str(caption)))].filter(Boolean);
  if (url === null) return lines(esc([str(b.alt), str(caption)].map(oneLine).filter(Boolean).join('\n\n')));
  const at = /^[a-z][a-z0-9+.-]*:/i.test(url) ? urlEsc(url) : `Attach:${url.split(/[/\\]/).pop().replace(/[?#].*$/, '').replace(/[^\p{L}\p{N}_.-]/gu, '_')}`;
  return [at, ...under].join(' \\\\\n');
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  return join([isMap(b.child) ? (b.child.type === 'table' ? table(b.child) : blocks([b.child], c)) : '', italic(b.caption)]);
}

// ||cell ||cell ||, one row a line, ||! before a head cell; a cell's own opening ! is escaped.
const cell = (x) => atStart(oneLine(inline(cellContent(x))));
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, h = '') => `||${Array.from({ length: n }, (_, j) => `${h}${cell(r[j] ?? '')} ||`).join('')}`;
  return [...(head.length ? [row(head, '!')] : []), ...cells.map((r) => row(r))].join('\n');
}

const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `# ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in @@ @@.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

const HANDLERS = {
  heading, h1: heading, h2: heading, h3: heading,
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
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote,
  divider: () => '----',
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
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/**
 * The document as PmWiki page text: (:title:) from the doc's title, the blocks, then the doc's
 * footnotes as a numbered list. `body: true` leaves the title out: the text alone, for a writer that
 * reads only the doc's words.
 */
export function toPmWiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, prefix: '', notesBlock };
  const title = !bare && isMap(doc) ? oneLine(str(doc.title).replace(/[\x00-\x1f\x7f]/g, ' ')) : '';
  const out = join([title && `(:title ${esc(title).replace(/:\)/g, ':[=)=]')}:)`, ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'pmwiki', writer: '@portable-doc/text toPmWiki', about: 'PmWiki page text, to paste into a school, club or project wiki', key: 'pmwiki', ending: 'pmwiki', mcp: true, options: [], flags: [],
    write: (doc) => toPmWiki(doc),
  },
  registry: [
    // PmWiki: its [= =] keeps part markup, never words. The page without its (:title:), whose word
    // "title" is no word of the doc's, as TiddlyWiki's row writes its body.
    { order: 209, name: 'PmWiki', package: '@portable-doc/text', export: 'toPmWiki', writes: 'pmwiki', write: (blocks) => ({ output: toPmWiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a PmWiki reader yet, it is unread and packages/text/pmwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no PmWiki reader here yet: packages/text/pmwiki-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  PmWiki: {
    anchors: { noAnchors: 'this writer sets no [[#name]] anchor on a heading: a link names a page, and a #link is its words alone' },
    'block-ids': { noAnchors: 'this writer sets no [[#name]] anchor on a block: a link names a page' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ([@ … @] blocks with no language, a @] inside one space apart)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its [@ @] block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a [@ @] block or as its plain text') },
    embeds: { unread: PINNED('links ([[address | words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which PmWiki's core has none of: a displayed equation's TeX in a [@ @] block, an inline one's in @@ @@") },
    escape: { unread: PINNED('escapes (each run PmWiki could read as markup wrapped in [= =])') },
    expandables: { marks: { mark: /^'''(.+)'''$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a # list at the end)') },
    images: { unread: PINNED("images (Attach:name for a local file, the address for a remote one, the alt in '' below)") },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[target | words]], with no title") },
    lists: { unread: PINNED('lists (* and # nested by repeat, ☐ and ☒ boxes, : term : definition; a start other than 1 is not kept)') },
    marks: { unread: PINNED("marks (''' '' @@ {+ +} {- -} '^ ^' and '_ _')") },
    meta: { unread: PINNED('page text, which carries no meta: PmWiki keeps page properties outside the text') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (-> before each line, the source on a last -> line)') },
    spans: { unread: 'a PmWiki simple table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in [@ @])') },
    title: { unread: PINNED('title (the (:title:) directive); the registry writes the body alone, and PmWiki text has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', 'a setting, which a [@ @] block has no place for; the schema types it as a plain string, so the test cannot tell its kind'],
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
