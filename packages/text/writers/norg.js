// SPDX-License-Identifier: Apache-2.0
// render --format norg: a doc as a Neorg (.norg) note, for Neovim. Its row of the render formats and its
// writer in the registry; the writer is here too. An @document.meta block (title, description, authors,
// categories, created, version 1.1.1), then * to ****** headings; *bold*, /italic/, _underline_, -strike-,
// `code`, ^sup^ and ,sub,; {address}[words] links, {:slug:}[words] for other docs and {# heading}[words]
// for anchors; .image src; - and ~ lists nested by repeat with ( ) and (x) tasks; $ term definitions; >
// quotes nested by repeat, callouts as quotes with the tone in bold first; @code, @math and @table; ^ n
// footnotes at the end and ___ for a divider; a mark inside a word joined to it with Neorg's link modifier :
// (un:*believ*:able). Doc text goes through one escape, esc.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, kidsOf, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Always text: what opens or parts a link, a link target, an escape or a free-form mark.
const ALWAYS = /[\\{}[\]<>|]/;
// Attached modifiers: one opens before a word (after a space, a mark or a line's start) and the ones this
// writer wraps words in also close after one. A comma closing after a word is left as written.
const MODS = /[*/_\-^,!$&%`]/;
const CLOSERS = /[*/_\-^]/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
// A heading, list, quote, definition, footnote, table or rule mark at a line's start, and a tag (@code, .image, |example, #name, +name).
// A mark is one sign repeated (**, ---, >>), as fromNorg reads one: a mixed run such as *~* is a bold ~,
// not a mark, so it is left as written and reads back bold.
const LINE_MARK = /^([ \t]*)(?=([*\-~>$^:%_=])\2*(?:[ \t]|$)|[@.|#+=][^\s])/gm;
const starts = (s) => s.replace(LINE_MARK, '$1\\');
/**
 * Text as Neorg shows it as written: the one escape every word of the doc goes through. Markup gets a \
 * before it. `where` is 'line' for whole lines, 'piece' for part of one (the line it ends up in escapes
 * its start) and 'meta' for a value in @document.meta.
 */
function esc(s, where = 'line') {
  const t = str(s);
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    const prev = t[i - 1] ?? '';
    const next = t[i + 1] ?? '';
    // A piece's last character is followed by whatever the line puts after it (a mark, a link, more
    // words), so there a modifier is escaped as if it could open or close.
    const open = where === 'piece' && next === '';
    const opens = MODS.test(ch) && !WORD.test(prev) && (open || (next !== '' && !SPACE.test(next)));
    const closes = CLOSERS.test(ch) && prev !== '' && !SPACE.test(prev) && (open || !WORD.test(next));
    out += ALWAYS.test(ch) || (where !== 'meta' && (opens || closes)) ? `\\${ch}` : ch;
  }
  return where === 'line' ? starts(out) : out;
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
const bold = (s) => (nonblank(s) ? `*${esc(oneLine(s), 'piece')}*` : '');
// An address inside { }: what would end it or part it percent-encoded.
const addr = (u) => u.replace(/[{}[\]\\\s]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
// A heading's words from an anchor: its dashes as spaces, with nothing that would end the link.
const anchorWords = (a) => oneLine(str(a).replace(/[-_]+/g, ' ').replace(/[{}[\]\\]/g, ''));
// A note of this workspace: a doc beside this one (./slug.json#anchor), as {:slug:# anchor}.
const PAGE = /^(?:\.\/)?([\w./-]+)\.json(?:#(\S*))?$/;

// The doc's notes, which a [n] after a word marks: set for one call.
let notes = [];
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) out += `{^ ${n}}`;
    else out += esc(parts[i], 'piece');
  }
  return out;
}

/* ── inline ── */

// {address}[words]; a doc beside this one is {:slug:}, an anchor {# heading}. A refused address is its words alone.
function link(href, label) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null) return esc(words, 'piece');
  const page = PAGE.exec(url);
  let target = addr(url);
  if (url.startsWith('#')) target = anchorWords(url.slice(1)) && `# ${anchorWords(url.slice(1))}`;
  else if (page && !page[1].split('/').includes('..')) target = `:${page[1]}:${anchorWords(page[2]) && `# ${anchorWords(page[2])}`}`;
  if (target === '') return esc(words, 'piece');
  return words === '' ? `{${target}}` : `{${target}}[${esc(words, 'piece')}]`;
}
// Whether fromNorg reads `|code|` back in free form: only where the code's first ` closes no plain code
// (a space before it, or a letter or digit after it), and no odd run of \ at its end escapes the closing |.
const freeForm = (s) => {
  const k = s.indexOf('`');
  let end = s.length;
  while (end > 0 && s[end - 1] === '\\') end--;
  return (/\s/.test(k === 0 ? '|' : s[k - 1]) || /[\p{L}\p{N}]/u.test(s[k + 1] ?? '|')) && (s.length - end) % 2 === 0;
};
// `code`; with a backtick in it, `|code|`; with |` in it, or a ` that would close it early, its words escaped.
// An empty code mark writes nothing.
const mono = (v) => {
  const s = oneLine(v);
  if (s === '') return v === '' ? '' : ' ';
  if (!s.includes('`')) return `\`${s}\``;
  return s.includes('|`') || !freeForm(s) ? esc(s, 'piece') : `\`|${s}|\``;
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARK_OF = { bold: '*', strong: '*', italic: '/', em: '/', underline: '_', u: '_', strike: '-', s: '-', strikethrough: '-', sup: '^', superscript: '^', sub: ',', subscript: ',', var: '/' };

function leaf(n, linked) {
  let value = leafValue(n);
  let isCode = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') isCode = true;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') value = markAttr(m, 'alias') || value;
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  let out = url !== undefined ? link(url, value) : isCode ? mono(value) : text(value);
  for (const w of [...new Set(wraps)]) out = wrap(w, out);
  return out;
}

// The mark or code a node is written in, outermost: what opens and closes its words, '' for none. A link
// (even a marked one, when it is written as a link) has none, and nor does sub's , which fromNorg reads no mark for.
function outerMark(n, linked) {
  if (!isMap(n)) return '';
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return MARK_OF[type];
  if (type === 'code') return '`';
  if (type !== 'text') return '';
  const raw = asList(n.marks);
  const names = raw.map(markName);
  const wraps = [];
  let code = false;
  for (let i = raw.length - 1; i >= 0; i--) {
    if (Object.hasOwn(MARK_OF, names[i])) wraps.push(MARK_OF[names[i]]);
    else if (names[i] === 'code') code = true;
  }
  if (wraps.length) return [...new Set(wraps)].at(-1);
  if (!linked && names.includes('link')) return '';
  return code ? '`' : '';
}
// Whether `piece` opens (or, `end`, closes) with the mark `m` right at its edge, its words beside it: a mark's
// words hold no space at their edges, so a mark char beside a space is written words, as is sub's , here.
const JOINS = /[*/_\-^`]/;
const edgeMark = (piece, m, end) => {
  if (!m || !JOINS.test(m) || piece.length < 2) return false;
  const [edge, inner] = end ? [piece.at(-1), piece.at(-2)] : [piece[0], piece[1]];
  return edge === m && !SPACE.test(inner);
};
const WORD_END = /[\p{L}\p{N}]$/u;
const WORD_COLON_END = /(?:^|[\p{L}\p{N}]):$/u;
const WORD_START = /^[\p{L}\p{N}]/u;
const COLON_WORD_START = /^:(?:[\p{L}\p{N}]|$)/u;
// Pieces side by side, one per node. A mark or code right beside a letter or digit is joined to it with
// Neorg's link modifier : (un:*believ*:able), as Neorg and fromNorg read no mark inside a word; a : of the
// words in that place gets its \ (a\:*b*), so it never reads as one, and so does a piece that is that : alone,
// as the words beside it may be the next piece's. Each edge is looked at once: a list, or a node of a type
// no writer knows, has no mark of its own, so its edges are those of the run it was just written as (`edges`).
let edges = null;
function joined(list, depth, linked) {
  const parts = [];
  let first = false;
  let closes = false;
  for (const n of list) {
    edges = null;
    let piece = inline(n, depth + 1, linked);
    if (piece === '') continue;
    const m = outerMark(n, linked);
    const run = m === '' ? edges : null;
    const opens = run ? run.opens : edgeMark(piece, m, false);
    if (parts.length === 0) first = opens;
    const last = parts.length - 1;
    if (opens && !closes && last >= 0) {
      const tail = parts[last].slice(-3);
      if (WORD_END.test(tail)) parts.push(':');
      else if (WORD_COLON_END.test(tail)) parts[last] = `${parts[last].slice(0, -1)}\\:`;
    } else if (closes && !opens) {
      const head = piece.slice(0, 3);
      if (WORD_START.test(head)) piece = `:${piece}`;
      else if (COLON_WORD_START.test(head)) piece = `\\${piece}`;
    }
    parts.push(piece);
    // Code whose ` could not wrap it is written as its escaped words: the ` it ends with closes nothing.
    closes = run ? run.closes : (m !== '`' || opens) && edgeMark(piece, m, true);
  }
  edges = { opens: first, closes };
  return parts.join('');
}

/** Inline content as Neorg, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP, 'piece');
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) return joined(unwrap(nodes), depth, linked);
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
    case 'wikilink': {
      const words = (str(n.alias) || inlineText(n.children) || str(n.target)).trim();
      const page = str(n.target).replace(/[{}[\]\\:]/g, '').trim();
      if (linked || page === '') return esc(words, 'piece');
      return words === page ? `{:${page}:}` : `{:${page}:}[${esc(words, 'piece')}]`;
    }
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
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
// * to ******, by level; inside a list, a quote or another block, its words in bold.
function heading(b, c) {
  const words = oneLine(inline(body(b)));
  if (words === '') return '';
  return c.depth > 0 ? wrap('*', words) : `${'*'.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '*' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '*')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');

// - or ~ items, one more for each level; a task list's ( ) and (x); bold terms as $ term over the definition.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return items.map((it) => join([`$ ${esc(oneLine(inlineText(itemContent(it))), 'piece')}`, ...asList(it.children).map((k) => para(inline(body(k))))], '\n')).join('\n\n');
  }
  const level = (c.level ?? 0) + 1;
  const mark = (ordered ? '~' : '-').repeat(level);
  const inner = { ...c, depth: c.depth + 1, level };
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '(x) ' : '( ) ') : '';
    const words = para(inline(itemContent(it)));
    const kids = asList(listChildren(it)).map((k) => block(k, inner)).filter(Boolean);
    return [`${mark} ${box}${words}`.trimEnd(), ...kids].join('\n');
  }).join('\n');
}

// Each line after > (one more for each level), so the lines read as one quote; a nested quote keeps its own.
function quotation(parts, c) {
  const mark = '>'.repeat((c.quote ?? 0) + 1);
  return join(parts, '\n').split('\n').filter((l) => l.trim() !== '').map((l) => (l.startsWith(`${mark}>`) ? l : `${mark} ${l}`)).join('\n');
}
const inQuote = (c) => ({ ...c, depth: c.depth + 1, quote: (c.quote ?? 0) + 1 });
const quote = (b, c, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b))), cite ? `— ${esc(oneLine(cite), 'piece')}` : ''], c);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, inQuote(c)))], c);

// @code lang … @end (or @math); a source line that would end the tag gets a \ before it. Its last
// newlines are cut in one pass from the end: /\n+$/ tried each newline of a run as a start, so a long
// run took quadratic time.
function ranged(tag, source, lang = '') {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  const kept = src.replace(/^([ \t]*)@end(?=\s|$)/gm, '$1\\@end');
  return `@${tag}${/^[\w+#.-]{1,40}$/.test(l) ? ` ${l}` : ''}\n${kept}\n@end`;
}
const codeBlock = (source, lang) => ranged('code', source, lang);
// Inline math as $|tex|$; TeX that holds |$ as `code`.
const inlineMath = (tex) => (oneLine(tex) === '' || oneLine(tex).includes('|$') ? mono(tex) : `$|${oneLine(tex)}|$`);
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? ranged('math', tex) : inlineMath(tex);
}

// .image src, its alt text under it and a caption in /italic/. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`.image ${addr(url)}`, alt && esc(alt), cap && `/${esc(cap, 'piece')}/`], '\n');
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `/${esc(cap, 'piece')}/`]);
}

// @table, cells parted by | and a - line after the head row; a caption in /italic/ under it. A table
// whose cells span has no @table form: it is written as its plain text.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => starts(Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? '')))).join(' | '));
  const cap = oneLine(caption);
  return join([['@table', ...(head.length ? [row(head), '-'] : []), ...cells.map(row), '@end'].join('\n'), cap && `/${esc(cap, 'piece')}/`]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// The notes at the end, each a ^ n footnote with its text under it.
const noteLines = (list) => list.map((t, i) => `^ ${i + 1}\n${t ? esc(t) : '—'}`).join('\n\n');

// Another block: its plain text as paragraphs, each equation in it as $|tex|$.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);
const under = (b, c, key) => asList(fieldOf(b, key)).map((k) => block(k, { ...c, depth: c.depth + 1 }));

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, heading])),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), codeBlock(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), ...under(b, c, 'children'), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...under(b, c, 'blocks')]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b))),
  divider: () => '___',
  // An action as a link of its label; a card as its plain text with each action a link, as written alone.
  action: (b) => para(link(str(b.href), str(b.label))),
  card: (b, c) => join([fallback({ ...b, slots: { ...(isMap(b.slots) ? b.slots : {}), action: [] } }), ...asList(isMap(b.slots) ? b.slots.action : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  columns: (b, c) => join(asList(b.columns).flatMap((col) => asList(col)).map((k) => block(k, { ...c, depth: c.depth + 1 }))),
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // A list's level runs on only into the lists nested in it.
    const own = LIST_TYPES.includes(type) ? c : { ...c, level: 0 };
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, own).replace(/^\n+/, '').trimEnd();
  } catch {
    return '';
  }
}

const metaList = (v) => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => esc(oneLine(x), 'meta')).filter(Boolean);
// key: value, or key: [ … ] with an item a line for a list of more than one.
function metaLine(key, v) {
  const items = metaList(v);
  if (!items.length) return '';
  return items.length === 1 && !Array.isArray(v) ? `${key}: ${items[0]}` : `${key}: [\n${items.map((x) => `  ${x}`).join('\n')}\n]`;
}

/**
 * The document as a Neorg note: its @document.meta block, the blocks, and the notes at the end. `body:
 * true` writes the blocks and notes alone, for a writer that reads only the doc's words, each once.
 */
export function toNorg(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  try {
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), noteLines(notes)]);
    const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
    const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) || oneLine(typeof meta.title === 'string' ? meta.title : '') : '';
    const fields = [metaLine('title', title), metaLine('description', meta.description), metaLine('authors', meta.author ?? meta.authors), metaLine('categories', meta.tags), metaLine('created', meta.date)].filter(Boolean);
    const head = bare || !fields.length ? '' : ['@document.meta', ...fields, 'version: 1.1.1', '@end'].join('\n');
    const page = join([head, out]);
    return page === '' ? '' : `${page}\n`;
  } finally {
    notes = [];
  }
}

export const writer = {
  order: 241,
  format: {
    // Not a playground tab yet. An image is an address Neorg reads; nothing is read here.
    name: 'norg', writer: '@portable-doc/text toNorg', about: 'a Neorg note for Neovim, with @document.meta, * headings, {links}[words], - ( ) tasks and @code blocks', key: 'norg', ending: 'norg', mcp: false, options: [], flags: [],
    write: (doc) => toNorg(doc),
  },
  registry: [
    // Neorg: the body without @document.meta, whose words repeat the title and meta, as VimWiki's row writes its body.
    { order: 221, name: 'Neorg', package: '@portable-doc/text', export: 'toNorg', writes: 'norg', write: (blocks) => ({ output: toNorg(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Neorg reader yet, it is unread and packages/text/norg-writer.test.mjs pins the form.
const PINNED = (what) => `no Neorg reader here yet: packages/text/norg-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Neorg: {
    anchors: { noAnchors: 'the Neorg writer writes no anchor of its own: a {# heading} link reaches a heading by its words' },
    'block-ids': { noAnchors: 'the Neorg writer writes no anchor for a block, so no {# id} link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@code with a one-word language, a source line that would end it given a \\)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in *bold* over its @code block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in @code or as its plain text') },
    embeds: { unread: PINNED('links ({address}[words] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as $|tex|$, a displayed one as its TeX in @math') },
    escape: { unread: PINNED('escapes (a \\ before each piece of Neorg markup in doc text)') },
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('notes (each [n] marker after a word as {^ n}, every note as a ^ n footnote at the end)') },
    images: { unread: PINNED('images (.image src, its alt text under it, a caption in /italic/)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item follow its line') },
    'link-words': { unread: PINNED("links: a link's words are its {target}[words] second part") },
    lists: { unread: PINNED('lists (- and ~ nested by repeat, ( ) and (x) tasks, $ term over its definition for bold terms)') },
    marks: { unread: PINNED('marks (*bold* /italic/ _underline_ -strike- ^sup^ ,sub, `code`)') },
    meta: { unread: PINNED('@document.meta block; the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (each line after >, one more > for each level, the source on a — line last)') },
    spans: { unread: 'a Neorg @table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: { form: /^\d+\. /m },
    terminal: { unread: PINNED('terminal blocks (the title in *bold*, each code block in @code)') },
    title: { unread: PINNED('title (title: in @document.meta); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['lang', "a setting, written only as a @code block's language; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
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
