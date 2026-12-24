// SPDX-License-Identifier: Apache-2.0
// render --format txt2tags: a doc as txt2tags markup (.t2t), which the txt2tags tool turns into man
// pages, LaTeX, HTML sites and more. Its row of the render formats and its writer in the registry; the
// writer is here too. The three header lines (title, meta.author, meta.date; an empty first line when
// there is no title), then = to ===== headings with [anchor] when the heading has an id; **bold**,
// //italic//, __underline__, --strike-- and ``mono``; [words address] links and [src] images; - bullet,
// + numbered and : definition lists nested by indent, each closed by an empty item; | rows with || on
// the head row; ``` code areas; quotes as tab-indented lines, a callout's tone in bold first; 20 dashes
// for a divider. Doc text goes through one escape, esc.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, kidsOf, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A run of txt2tags marks anywhere: ** // __ -- `` '' "" (two or more of one), [ ] and | (a table cell's
// edge); and a list,
// heading or comment mark where a line starts (- and : open a list only with a space after them).
const MARKS = /(?:\*{2,}|\/{2,}|_{2,}|-{2,}|`{2,}|'{2,}|"{2,}|[[\]|])+/g;
const LINE_MARK = /^([ \t]*)([-:](?=[ \t]|$)|[+=%]+)/gm;
const raw = (s) => `""${s}""`;
/**
 * Text as txt2tags shows it as written: the one escape every word of the doc goes through. Each risky
 * run goes in "" raw marks, whose words txt2tags never reads as marks (it escapes them for its target,
 * so { } < > stay text there too). `where` is 'line' for whole lines, 'piece' for part of one (the line
 * it ends up in escapes its start) and 'plain' for a heading or header line, which txt2tags reads for
 * no marks at all: there it is the words on one line.
 */
function esc(s, where = 'line') {
  const t = str(s);
  if (where === 'plain') return oneLine(t);
  const out = t.replace(MARKS, raw);
  return where === 'line' ? starts(out) : out;
}
const starts = (s) => s.replace(LINE_MARK, (_, pad, mark) => `${pad}${raw(mark)}`);
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (a tab in is a quote), a blank one dropped.
const para = (s) => starts(s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, pad) => s.replace(/^(?=.)/gm, pad);
// A mark around the words, never around the spaces at their ends (txt2tags needs marks glued on).
// Words that start with one copy of the mark's sign have it in "" raw marks: txt2tags reads no mark
// whose words start with its sign, so ///usr/bin// would show as written.
function wrap(mark, s) {
  const core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  const words = core[0] === mark[0] && core[1] !== mark[0] ? raw(core[0]) + core.slice(1) : core;
  return `${s.slice(0, lead)}${mark}${words}${mark}${s.slice(lead + core.length)}`;
}
// The signs of the marks wrap writes. Next to a mark, one copy of its sign in the text beside it would
// make a run of three that txt2tags reads as no mark (x***y**) or as the mark's last words (**y***z).
const SIGN = new Set(['*', '/', '_', '-']);
// Inline pieces written one after another; where two meet on one sign and one side is a single copy of
// it (text, as every run of two or more in text is already raw), that copy goes in "" raw marks.
function glue(parts) {
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1];
    const b = parts[i];
    const c = b[0];
    if (!SIGN.has(c) || a.at(-1) !== c) continue;
    if (b[1] !== c) parts[i] = raw(c) + b.slice(1);
    else if (a.at(-2) !== c) parts[i - 1] = a.slice(0, -1) + raw(c);
  }
  return parts.join('');
}
const bold = (s) => (nonblank(s) ? `**${esc(oneLine(s), 'piece')}**` : '');
// An address as txt2tags reads one: what its link pattern has no place for, percent-encoded.
const addr = (u) => u.replace(/[^A-Za-z0-9%._/~:,=$@&+\-?#;*]/gu, (ch) => [...new TextEncoder().encode(ch)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join(''));
const IMAGE = /^[\w,.+%$#@!?~/-]+\.(?:png|jpe?g|gif|eps|bmp|svg)$/i;

/* ── inline ── */

// [words address]; a refused address is its words alone.
function link(href, label) {
  const url = safeUrl(href);
  const words = oneLine(label);
  if (url === null) return esc(words, 'piece');
  return `[${words === '' ? esc(url, 'piece') : esc(words, 'piece')} ${addr(url)}]`;
}
// ``mono``; text holding `` is its words, escaped. Code of only spaces is a space, so the words beside
// it stay apart; empty code writes nothing.
function mono(v) {
  const s = oneLine(v);
  if (s === '') return str(v) === '' ? '' : ' ';
  return s.includes('``') ? esc(s, 'piece') : `\`\`${s}\`\``;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// sup and sub have no txt2tags mark: their words stay, unmarked.
const MARK_OF = { bold: '**', strong: '**', italic: '//', em: '//', var: '//', underline: '__', u: '__', strike: '--', s: '--', strikethrough: '--', sup: '', superscript: '', sub: '', subscript: '' };

function leaf(n, linked) {
  let value = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const marks = asList(n.marks);
  const firstLink = marks.findIndex((m) => markName(m) === 'link');
  for (let i = marks.length - 1; i >= 0; i--) {
    const name = markName(marks[i]);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(marks[i], 'href'); }
    else if (name === 'wikilink') value = markAttr(marks[i], 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(marks[i], 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(marks[i], 'name')}`;
    else if (name === 'valueref') value = markAttr(marks[i], 'fallback');
  }
  let out = url !== undefined ? link(url, value) : isCode ? mono(value) : esc(value, 'piece');
  for (const w of [...new Set(wraps)]) out = wrap(w, out);
  return out;
}

// Marks that set a leaf's words: a leaf under one writes them even with no text, so it is never grouped.
const SETS_WORDS = new Set(['wikilink', 'blockref', 'tag', 'valueref']);
const signOf = (name) => (Object.hasOwn(MARK_OF, name) ? MARK_OF[name] : '');
// The wrap signs a node puts around its words, for a text leaf (its marks) or a mark node (its type);
// null for any other node, or a leaf under a mark that sets its words. Marks leaf ignores count as none.
function signsOf(n) {
  if (!isMap(n)) return null;
  if (n.type === 'code') return new Set();
  if (n.type !== 'text') return Object.hasOwn(MARK_OF, str(n.type)) ? new Set([signOf(n.type)].filter(Boolean)) : null;
  const signs = new Set();
  for (const m of asList(n.marks)) {
    const name = markName(m);
    if (SETS_WORDS.has(name)) return null;
    if (signOf(name) !== '') signs.add(signOf(name));
  }
  return signs;
}
const markedAs = (n, name) => asList(n.marks).some((m) => markName(m) === name);
const codeWords = (n) => (n.type === 'code' ? codeValue(n) : leafValue(n));
// Code with no mark around it: a code node, or a leaf marked code and nothing but marks with no sign.
const bareCode = (n, signs) => isMap(n) && (n.type === 'code' || (n.type === 'text' && signs?.size === 0 && markedAs(n, 'code') && !markedAs(n, 'link')));
// A node without the mark of one sign: a leaf less its marks of that sign; a mark node of that sign is
// its children, each leaf of them less that sign too.
function without(n, sign) {
  if (n.type !== 'text') return signOf(n.type) === sign ? kidsOf(n).flatMap((c) => (isMap(c) && c.type === 'text' ? without(c, sign) : [c])) : [n];
  return [{ ...n, marks: asList(n.marks).filter((m) => signOf(markName(m)) !== sign) }];
}

// What a node writes, as two facts: empty (nothing at all) and breaks (holds a line end). Kept per node
// for one inline write (inline at depth 0 starts a fresh map, so a doc changed between writes is read
// anew) and cut at MAX_VALUE_DEPTH, so asking for every node of a row and the rows inside it stays linear.
let FACTS = new WeakMap();
const OPAQUE = { empty: false, breaks: false };
function factsOf(n, depth) {
  if (typeof n === 'string') return { empty: n === '', breaks: n.includes('\n') };
  if (!isMap(n)) return OPAQUE;
  if (depth >= MAX_VALUE_DEPTH) return { empty: false, breaks: true };
  let f = FACTS.get(n);
  if (f) return f;
  const type = str(n.type);
  if (type === 'hardBreak' || type === 'break') f = { empty: false, breaks: true };
  else if (type === 'code') f = { empty: mono(codeValue(n)) === '', breaks: false };
  else if (type === 'text') {
    const words = leafValue(n);
    // A link writes its address when it has no words, and a mark that sets words writes them. Code and
    // links are written on one line, so they break none.
    const oneLined = markedAs(n, 'code') || markedAs(n, 'link');
    f = { empty: words === '' && signsOf(n) !== null && !markedAs(n, 'link'), breaks: !oneLined && words.includes('\n') };
  } else if (Object.hasOwn(MARK_OF, type)) {
    f = { empty: true, breaks: false };
    for (const c of unwrap(kidsOf(n))) {
      const k = factsOf(c, depth + 1);
      f = { empty: f.empty && k.empty, breaks: f.breaks || k.breaks };
    }
  } else f = OPAQUE;
  FACTS.set(n, f);
  return f;
}

// Inline pieces side by side. Pieces under the same mark, each wrapped on its own, would put a closer
// right before an opener: **a****b** makes one run of four, which txt2tags reads as bold a** then b**,
// and ``a````b`` as code a`` then b``; txt2tags has no empty mark to part them. So a row of pieces that
// share a mark goes in it once (**a//b//**), the longest row first, and code side by side is one span,
// less any code of only spaces at its ends, which stays a space outside it (``npm`` install).
// Pieces that write nothing are left out first, so they part no row. A piece holding a line end joins
// no row, so no row spans a line end; byLine first cuts off the words such a leaf has on the line of a
// neighbour, so they still join it. Each level takes one sign away, so the work stays linear in the row.
// A row with each marked leaf that holds a line end cut where it meets a neighbour of a shared mark:
// its words before the first line end, and after the last, become their own leaves, which join the row
// on their line, and the rest (one leaf from the first line end to the last) joins none. A leaf with no
// such neighbour stays whole, as it was written before. Code and links are one line as they are written.
function byLine(nodes) {
  const signs = nodes.map(signsOf);
  const shares = (i, j) => signs[j] != null && [...signs[i]].some((sg) => signs[j].has(sg));
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const words = signs[i] !== null && n.type === 'text' && !markedAs(n, 'code') && !markedAs(n, 'link') ? leafValue(n) : '';
    const first = words.indexOf('\n');
    if (first < 0) {
      out.push(n);
      continue;
    }
    const last = words.lastIndexOf('\n');
    const cut = [i > 0 && shares(i, i - 1) ? first : 0, i + 1 < nodes.length && shares(i, i + 1) ? last + 1 : words.length];
    for (const value of [words.slice(0, cut[0]), words.slice(cut[0], cut[1]), words.slice(cut[1])]) if (value !== '') out.push({ ...n, value });
  }
  return out;
}
function row(list, depth, linked) {
  const nodes = byLine(list.filter((n) => !factsOf(n, depth).empty));
  const signs = nodes.map((n) => (factsOf(n, depth).breaks ? null : signsOf(n)));
  const parts = [];
  for (let i = 0; i < nodes.length;) {
    let end = i + 1;
    let best = null;
    for (const s of depth < MAX_VALUE_DEPTH ? signs[i] ?? [] : []) {
      let j = i + 1;
      while (j < nodes.length && signs[j]?.has(s)) j++;
      if (j > end) [end, best] = [j, s];
    }
    if (best !== null) parts.push(wrap(best, row(unwrap(nodes.slice(i, end).flatMap((n) => without(n, best))), depth + 1, linked)));
    else if (signs[i] !== null && bareCode(nodes[i], signs[i])) {
      if (nonblank(codeWords(nodes[i]))) {
        while (end < nodes.length && signs[end] !== null && bareCode(nodes[end], signs[end])) end++;
        while (!nonblank(codeWords(nodes[end - 1]))) end--;
      }
      parts.push(end - i > 1 ? mono(nodes.slice(i, end).map(codeWords).join('')) : inline(nodes[i], depth, linked));
    } else parts.push(inline(nodes[i], depth, linked));
    i = end;
  }
  return glue(parts);
}

/** Inline content as txt2tags, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth > 0) return inlineAt(nodes, depth, linked);
  const outer = FACTS;
  FACTS = new WeakMap();
  try {
    return inlineAt(nodes, 0, linked);
  } finally {
    FACTS = outer;
  }
}
function inlineAt(nodes, depth, linked) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP, 'piece');
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes), 'piece');
  if (Array.isArray(nodes)) return row(unwrap(nodes), depth + 1, linked);
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(kidsOf(n), depth + 1, linked);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(kidsOf(n)));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), 'piece');
    case 'blockref': return esc(`^${str(n.anchor)}`, 'piece');
    case 'tag': return esc(`#${str(n.name)}`, 'piece');
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '), 'piece');
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), 'piece');
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n), 'piece');
    }
  }
}

/* ── blocks ── */

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 5) : 2;
}
// = to =====, by level, closed by the same run, [anchor] after it when the heading has an id; the
// words as written (txt2tags reads no marks in a title). Inside a list or another block, its words in bold.
function heading(b, c) {
  if (c.depth > 0) return bold(inlineText(body(b)));
  const words = esc(inlineText(body(b)), 'plain');
  if (words === '') return '';
  const run = '='.repeat(rankOf(b));
  const id = str(b.id).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return `${run} ${words} ${run}${id ? `[${id}]` : ''}`;
}

// The blocks under an item, each indented to the item's words, so txt2tags reads them as part of it.
const under = (list, c, pad) => asList(list).map((k) => indent(block(k, { ...c, depth: c.depth + 1 }), pad)).filter(Boolean);
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '**' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '**')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0;

// - or + items, nested by indent; [ ] and [X] boxes; bold terms over blocks as : definitions. Each
// list ends with its empty item, so the next block or item is not read into it.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  const def = !ordered && b.task !== true && items.every(isTerm);
  const mark = def ? ':' : ordered ? '+' : '-';
  const rows = items.map((it) => {
    const box = b.task === true ? raw(isMap(it) && it.checked === true ? '[X]' : '[ ]') + ' ' : '';
    const words = indent(para(inline(def ? inlineText(itemContent(it)) : itemContent(it))), '  ').trimStart();
    return [`${mark} ${box}${words}`.trimEnd(), ...under(def ? it.children : listChildren(it), c, '  ')].join('\n');
  });
  return [...rows, mark].join('\n');
}

// Lines a tab in: a callout's tone label (and title) in bold first, a quote's source last.
const quotation = (parts) => indent(join(parts), '\t');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b))), cite ? `— ${esc(oneLine(cite))}` : '']);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// A ``` area, the source as written; a line that would close it gets a space first.
function codeBlock(source) {
  const src = str(source).replace(/\n+$/, '');
  return src.trim() === '' ? '' : `\`\`\`\n${src.replace(/^(```\s*)$/gm, ' $1')}\n\`\`\``;
}
const equation = (b) => (str(b.tex).trim() === '' ? '' : b.display === true ? codeBlock(str(b.tex).trim()) : mono(b.tex));

// [src] for an image file txt2tags can show; another safe address is a link; the alt and caption in
// //italic// under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const words = [oneLine(b.alt), oneLine(caption)].filter(Boolean).join(' — ');
  if (url === null) return lines(esc(words));
  const shown = IMAGE.test(url) ? `[${url}]` : link(url, words || url);
  return join([shown, IMAGE.test(url) && words ? `//${esc(words, 'piece')}//` : '']);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `//${esc(cap, 'piece')}//`]);
}

// | rows, || opening the head row; a caption in //italic// under the table.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, open = '|') => `${open} ${Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''))) || ' ').join(' | ')} |`;
  const cap = oneLine(caption);
  return join([[...(head.length ? [row(head, '||')] : []), ...cells.map((r) => row(r))].join('\n'), cap && `//${esc(cap, 'piece')}//`]);
}

// Another block: its plain text as paragraphs, each equation in it kept as ``mono``.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);
const nested = (list, c) => list.map((k) => block(k, { ...c, depth: c.depth + 1 }));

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
  code: (b) => codeBlock(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), codeBlock(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), ...nested(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...nested(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...nested(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  divider: () => '-'.repeat(20),
  // An action is its [label address] link; a card its slots in reading order, a columns block each
  // column whole before the next, so a link in them is written as it is alone.
  action: (b) => starts(link(str(b.href), str(b.label))),
  card: (b, c) => join(['media', 'title', 'body', 'action'].flatMap((k) => nested(asList(isMap(b.slots) ? b.slots[k] : []), c))),
  columns: (b, c) => join(asList(b.columns).flatMap((col) => nested(asList(col), c))),
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+/, '').trimEnd();
  } catch {
    return '';
  }
}

const metaText = (v) => oneLine(Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' || typeof v === 'number' ? str(v) : '');

/**
 * The document as txt2tags: the header's three lines (title, author, date; an empty first line when
 * there is no title, which txt2tags reads as no header), a blank line, then the blocks. `body: true`
 * writes the blocks alone, for a writer that reads only the doc's words, each once.
 */
export function toTxt2tags(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const out = join(all.map((b) => block(b, { depth: 0 })));
  if (bare) return out === '' ? '' : `${out}\n`;
  const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) && !Array.isArray(doc) ? esc(oneLine(doc.title) || metaText(meta.title), 'plain') : '';
  if (title === '') return out === '' ? '' : `\n${out}\n`;
  const head = [title, esc(metaText(meta.author ?? meta.authors), 'plain'), esc(metaText(meta.date), 'plain')].join('\n');
  return `${join([head, out])}\n`;
}

export const writer = {
  order: 241,
  format: {
    // Not a playground tab yet. An image is an address txt2tags reads; nothing is read here.
    name: 'txt2tags', writer: '@portable-doc/text toTxt2tags', about: 'txt2tags markup (.t2t) that the txt2tags tool turns into man pages, LaTeX and HTML sites', key: 'txt2tags', ending: 't2t', mcp: false, options: [], flags: [],
    write: (doc) => toTxt2tags(doc),
  },
  registry: [
    // txt2tags: the body without the header lines, whose words repeat the title and meta.
    { order: 221, name: 'txt2tags', package: '@portable-doc/text', export: 'toTxt2tags', writes: 'txt2tags', write: (blocks) => ({ output: toTxt2tags(blocks, { body: true }) }) },
  ],
};

// No writers-keep test has a txt2tags reader yet: each is unread, and packages/text/txt2tags-writer.test.mjs pins the form.
const PINNED = (what) => `no txt2tags reader here yet: packages/text/txt2tags-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...). A test-side declaration, kept out of the runtime: render, MCP and the playground read
// only `writer`. Blocks with no txt2tags form (cards, columns, steps, charts, notes and the rest) are
// written as their plain text in paragraphs, so their words stay but their shape is dropped.
export const keeps = {
  txt2tags: {
    anchors: { noAnchors: PINNED("anchors: a heading's id as its [anchor], none made from its words") },
    'block-ids': { noAnchors: 'the txt2tags writer writes an anchor for a heading only: no other block can carry an id' },
    callouts: { unread: PINNED('callouts (a quote a tab in, the tone label and title in **bold** first)') },
    code: { unread: PINNED('code (a ``` area with the source as written; a language has no place in it)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in **bold** over its ``` area') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a ``` area or as its plain text') },
    embeds: { unread: PINNED('links ([words address] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as ``mono``, a displayed one as its TeX in a ``` area') },
    escape: { unread: PINNED('escapes (each run of txt2tags marks in doc text inside "" raw marks)') },
    expandables: { unread: PINNED('expandables, written as the summary in **bold** over the blocks') },
    footnotes: { unread: 'txt2tags has no footnotes: a note block is dropped as markup and written as its plain text' },
    images: { unread: PINNED('images ([src] for an image file, the alt and caption in //italic// under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are its [words address] first part") },
    lists: { unread: PINNED('lists (- + and : nested by indent and closed by an empty item, [ ] and [X] boxes)') },
    marks: { unread: PINNED('marks (**bold** //italic// __underline__ --strike-- ``mono``; sup and sub have no form)') },
    meta: { unread: PINNED('header lines (title, author and date); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (lines a tab in, the source on a — line last)') },
    spans: { unread: 'a txt2tags table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: { unread: PINNED('blocks it has no form for, steps among them, written as their plain text in paragraphs') },
    terminal: { unread: PINNED('terminal blocks (the title in **bold**, each code block in a ``` area)') },
    title: { unread: PINNED('title (the first header line); the registry writes the body alone') },
    words: { unread: PINNED('words: each word of the plain text is in the markup, marks in "" raw marks') },
  },
};
