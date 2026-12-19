// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: a doc as a VimWiki page (the default syntax), to browse and edit in Vim. Its
// row of the render formats and its writer in the registry; the writer is here too. %title and %date
// from the doc's title and meta, a :tag: line from meta.tags, then = to ====== headings with matching
// closers; *bold*, _italic_, ~~strike~~, ^sup^, ,,sub,, and `code`; [[address|words]] links, other docs
// as [[slug|words]] and anchors as [[#anchor]]; {{src|alt}} images; - and 1. lists nested by indent,
// [ ] and [X] boxes, term:: definition for bold terms; | rows with a |---| line after the head row;
// {{{lang ... }}} code; quotes and callouts (the tone in bold first) as lines indented four spaces;
// [n] notes with their texts at the end; ---- for a divider; a line break as <br>. Doc text goes through one escape, esc.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// A run of VimWiki markup anywhere (with the marks that join its last character, so no cluster is cut);
// a : that would open a :tag: after a space; and a list, heading, setting or rule mark where a line starts.
const MARKUP = /(?:[*_~^$<>{}[\]|]|,,|::)+[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
const TAG_OPEN = /(^|\s)(:+)(?=\S)/g;
const LINE_MARK = /^([ \t]*)([-#](?=\s|$)|-(?=-)|\d+[.)](?=\s|$)|(?:[a-zA-Z]|[ivxlcdm]+|[IVXLCDM]+)\)(?=\s|$)|=+|%)/gm;
// VimWiki has no way to write a backtick outside a code block: it is the full-width grave that looks like one (not a letter, so the words beside it stay apart).
const TICK = /`/g;
const LOOK_ALIKE = '\uff40';
// What a link's or an image's words cannot hold: they end it, part it, or turn to markup in it.
const LINK_UNSAFE = /[[\]\\|{}<>`]/;
const code = (s) => `\`${s}\``;
const starts = (s) => s.replace(LINE_MARK, (_, pad, mark) => `${pad}${code(mark)}`);
// A tag name's first and last hyphens cut in one pass from each end: /^-+|-+$/g tried each hyphen
// of a run as a start, so a long run took quadratic time.
function edgeHyphensCut(t) {
  let start = 0;
  while (start < t.length && t[start] === '-') start++;
  let end = t.length;
  while (end > start && t[end - 1] === '-') end--;
  return t.slice(start, end);
}
// A bare web address as the VimWiki import reads one: http:// or https:// after a non-word, up to a
// space or one of " ' < > ` [ ] { } |, its sentence's stop left out. Its words, a word character the
// import tests code unit by code unit.
const WEB = /https?:\/\/[^\s<>"'`[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
// Where the address the import reads at t[i] ends, when it can be written as it stands, else -1, and
// where the search for the next one starts. The import reads such an address whole, so the markup in
// it is the address's own. It is written as it stands only when nothing written after it can join it:
// the import's match stops inside t, at a space or a character no address holds (a ` is written as its
// look-alike, which an address holds), with words that are not spaces after it (`solid`: where t's
// last such character is), since the closer of a mark round t goes before t's last spaces; or
// `endFree` says what follows t: true for only spaces, a line's end or the end, 'mark' for the closer
// of a mark round t, which then ends the address unless its last character joins that closer
// (~ before ~~, , before ,, and so on). And only when nothing in it could close a mark
// written round it: no ~~ ^ or ,, and each * and _ in it followed by a word character, as the import
// closes * and _ only before a non-word. Else every character of the match is escaped, as before.
function webAt(t, i, solid, endFree) {
  WEB.lastIndex = i;
  const m = WEB.exec(t);
  if (m === null) return [-1, i + 1];
  const skip = i + m[0].length;
  if (t[skip] === '`') return [-1, skip];
  if (skip >= t.length || solid < skip) {
    if (endFree === 'mark' ? '~,^*_'.includes(m[0][m[0].length - 1]) : endFree !== true) return [-1, skip];
  }
  let url = m[0];
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  url = url.slice(0, end);
  if (url.length <= url.indexOf('://') + 3 || safeUrl(url) === null) return [-1, skip];
  if (url.includes('~~') || url.includes('^') || url.includes(',,')) return [-1, skip];
  for (let k = 0; k < url.length; k++) {
    if ((url[k] === '*' || url[k] === '_') && !WORD.test(url[k + 1] ?? '')) return [-1, skip];
  }
  return [i + url.length, i + url.length];
}
const TAG_AFTER = /(\s)(:+)(?=\S)/g;
// Words with no address in them, escaped; `first` when they start the escaped text, where a : opens a tag.
const plainEsc = (t, first) => t.replace(TICK, LOOK_ALIKE).replace(MARKUP, code).replace(first ? TAG_OPEN : TAG_AFTER, (_, pad, c) => `${pad}${code(c)}`);
/**
 * Text as VimWiki shows it as written: the one escape every word of the doc goes through. Each run of
 * markup goes in `code`, whose words VimWiki never reads as markup; a bare web address the import reads
 * whole is written as it stands (webAt), so an _ in it never cuts the address the link goes to.
 * `where` is 'line' for whole lines, 'piece' for part of one (the line it ends up in escapes its
 * start), 'link' for a link's or image's words (as written, or null when they hold what the link
 * cannot) and 'tag' for a :tag: name. `afterWord`: the text is written right after a word character,
 * where the import reads no address at its start. `endFree`: what is written after it (webAt): true for
 * only spaces, a line's end or the end, 'mark' for a mark's closer, false when that is not known.
 */
function esc(s, where = 'line', afterWord = false, endFree = false) {
  const t = str(s);
  if (where === 'link') return LINK_UNSAFE.test(t) ? null : t;
  if (where === 'tag') return edgeHyphensCut(t.replace(/[\s:]+/g, '-').replace(/[`[\]|{}<>]/g, ''));
  const parts = [];
  let from = 0;
  let solid = -2;
  for (let i = t.indexOf('http'); i !== -1; i = t.indexOf('http', i)) {
    if (solid === -2) for (solid = t.length - 1; solid >= 0 && /\s/.test(t[solid]); solid--);
    const [end, next] = (i === 0 ? afterWord : WORD.test(t[i - 1])) ? [-1, i + 1] : webAt(t, i, solid, endFree);
    if (end !== -1) {
      parts.push(plainEsc(t.slice(from, i), from === 0), t.slice(i, end));
      from = end;
    }
    i = next;
  }
  const out = from === 0 ? plainEsc(t, true) : `${parts.join('')}${plainEsc(t.slice(from), false)}`;
  return where === 'line' ? starts(out) : out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (four spaces in is a quote), a blank one dropped.
// A break the words wrote (text writes every \n as <br> and a newline, and the escape keeps < out of the
// words, so each <br> here is one). The spaces after a break stay on its line: a line's own lead is cut.
const BREAK_LINE = /<br>\n(?=[ \t])/g;
const para = (s) => starts(s.replace(BREAK_LINE, '<br>').split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
// Inline content on one line (a heading, a term's definition, a cell): each break a <br> the next words follow.
const inlineLine = (s) => oneLine(s.replace(/<br>\n/g, '<br>'));
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const indent = (s, n) => s.replace(/^(?=.)/gm, ' '.repeat(n));
function wrap(mark, s) {
  let core = s.trim();
  if (!mark || core === '') return s;
  const lead = s.length - s.trimStart().length;
  const rest = s.slice(lead + core.length);
  // A last , would join the ,, closer and end the mark one comma early (the escape keeps a lone , as it stands).
  if (mark === ',,' && core[core.length - 1] === ',') core = `${core.slice(0, -1)}${code(',')}`;
  return `${s.slice(0, lead)}${mark}${core}${mark}${rest}`;
}
const bold = (s) => (nonblank(s) ? `*${esc(oneLine(s))}*` : '');
// An address inside [[ ]] or {{ }}: what would end or part it percent-encoded.
const addr = (u) => u.replace(/[[\]|\\{}`\s]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
// A page of this wiki: a doc beside this one (./slug.json#anchor), as the VimWiki import writes it.
const PAGE = /^(?:\.\/)?([\w./-]+)\.json(#[^\s]*)?$/;

// The doc's notes, which a [n] after a word marks: set for one call.
let notes = [];
function text(s, afterWord = false, endFree = false) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] !== undefined && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) out += `[${n}]`;
    // After the first part, a ] (a note's [n], or one in `code`) stands before it.
    else out += esc(parts[i], 'piece', i === 0 && afterWord, i === parts.length - 1 && endFree);
  }
  // A line break in the words is written <br> as a hardBreak is: a bare newline VimWiki reads as a space.
  return out.replace(/\n/g, '<br>\n');
}

/* ── inline ── */

// [[address|words]]; a doc beside this one is its page, [[slug#anchor|words]]. Words the link cannot
// hold are written before it, escaped; a refused address is its words alone.
function link(href, label, afterWord = false) {
  const words = oneLine(label);
  const url = safeUrl(href);
  if (url === null) return esc(words, 'piece', afterWord);
  const page = PAGE.exec(url);
  const target = page && !page[1].split('/').includes('..') ? `${page[1]}${page[2] ?? ''}` : url;
  const to = addr(target);
  if (words === '' || words === target || words === url || `#${words}` === target) return `[[${to}]]`;
  const held = esc(words, 'link');
  return held === null ? `${esc(words, 'piece', afterWord)} [[${to}]]` : `[[${to}|${held}]]`;
}
// `code`, its backticks the look-alike; an empty code mark writes nothing.
const mono = (v) => {
  const s = oneLine(v).replace(TICK, LOOK_ALIKE);
  if (s === '') return v === '' ? '' : ' ';
  return code(s);
};

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Underline has no VimWiki mark: its words stay, unmarked.
const MARK_OF = { bold: '*', strong: '*', italic: '_', em: '_', underline: '', u: '', strike: '~~', s: '~~', strikethrough: '~~', sup: '^', superscript: '^', sub: ',,', subscript: ',,', var: '_' };

// `open`: the marks already written round this text. A mark open again inside itself is written once: VimWiki
// reads *a *b* c* as a bold that ends at the inner closer, and __a__ as words with _ in them.
function leaf(n, linked, afterWord, endFree, open = []) {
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
  // A mark written round the words stands between them and a word before, and its closer after them.
  const own = [...new Set(wraps)].filter((w) => w !== '' && !open.includes(w));
  const marked = own.length > 0;
  let out = url !== undefined ? link(url, value, afterWord && !marked) : isCode ? mono(value) : text(value, afterWord && !marked, marked ? 'mark' : endFree);
  for (const w of own) out = wrap(w, out);
  return out;
}

// Whether a node is written starting with a space or a line break, where the import ends an address: a
// string or a text run whose marks are marks VimWiki writes round it (its first spaces stay before them).
const spaceFirst = (n) =>
  typeof n === 'string' ? /^\s/.test(n) : isMap(n) && str(n.type) === 'text' && asList(n.marks).every((m) => Object.hasOwn(MARK_OF, markName(m))) && /^\s/.test(leafValue(n));
// Two pieces written side by side, so that a lone , or : at the end of one and the start of the other never
// join into ,, (a subscript's mark) or :: (a definition's): the escape keeps a lone one as it stands. The
// one that is not part of a mark goes in `code`; a mark's closer next to a mark's opener stays as it is.
function apart(prev, part) {
  const c = part[0];
  if ((c !== ',' && c !== ':') || prev[prev.length - 1] !== c) return [prev, part];
  if (part[1] !== c) return [prev, `${code(c)}${part.slice(1)}`];
  if (prev[prev.length - 2] !== c) return [`${prev.slice(0, -1)}${code(c)}`, part];
  return [prev, part];
}

/**
 * Inline content as VimWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH.
 * `afterWord`: it is written right after a word character, so the import reads no address at its start.
 * `endFree`: what is written after it, as esc takes it: true for a paragraph's words or a cell's.
 * `open`: the marks already written round it; a mark open again inside itself adds only its words.
 */
function inline(nodes, depth = 0, linked = false, afterWord = false, endFree = false, open = []) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP, 'piece', afterWord);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes), afterWord, endFree);
  if (Array.isArray(nodes)) {
    // Each node's last character, a code unit as the import reads it, tells the next one what stands
    // before it; the last node has what follows the run after it, and a node before words that start
    // with a space or a line break knows an address in it ends there.
    const parts = [];
    let after = afterWord;
    let last = -1;
    const all = unwrap(nodes);
    for (let k = 0; k < all.length; k++) {
      const free = k === all.length - 1 ? endFree : spaceFirst(all[k + 1]);
      let part = inline(all[k], depth + 1, linked, after, free, open);
      if (part === '') continue;
      if (last !== -1) [parts[last], part] = apart(parts[last], part);
      after = WORD.test(part[part.length - 1]);
      last = parts.push(part) - 1;
    }
    return parts.join('');
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const type = str(n.type);
  // A mark not yet open round these words is written round them; one already open adds only its words.
  const mark = Object.hasOwn(MARK_OF, type) && MARK_OF[type] !== '' && !open.includes(MARK_OF[type]) ? MARK_OF[type] : '';
  const kids = () => inline(asList(n.children), depth + 1, linked, afterWord && !mark, mark ? 'mark' : endFree, mark ? [...open, mark] : open);
  if (Object.hasOwn(MARK_OF, type)) return wrap(mark, kids());
  switch (type) {
    case 'text': return leaf(n, linked, afterWord, endFree, open);
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), inlineText(asList(n.children)), afterWord);
    case 'hardBreak': case 'break': return '<br>\n';
    case 'wikilink': {
      const words = (str(n.alias) || inlineText(n.children) || str(n.target)).trim();
      const page = str(n.target).replace(/[[\]|\\{}`]/g, '').trim();
      if (linked || page === '') return esc(words, 'piece', afterWord);
      const held = esc(words, 'link');
      return words === page ? `[[${page}]]` : held === null ? `${esc(words, 'piece', afterWord)} [[${page}]]` : `[[${page}|${held}]]`;
    }
    case 'blockref': return esc(`^${str(n.anchor)}`, 'piece');
    case 'tag': return esc(`#${str(n.name)}`, 'piece');
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '), 'piece', afterWord);
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), 'piece', afterWord);
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, afterWord, endFree, open) : esc(objectText(n), 'piece', afterWord);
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
// = to ======, by level, closed by the same run; inside a list or another block, its words in bold.
function heading(b, c) {
  // At the top its words end before ' =': in a list, before the closing *.
  // In a list its words go in bold, so a bold in them is written as its words alone.
  const words = inlineLine(inline(body(b), 0, false, false, c.depth === 0, c.depth > 0 ? ['*'] : []));
  if (words === '') return '';
  const run = '='.repeat(rankOf(b));
  return c.depth > 0 ? wrap('*', words) : `${run} ${words} ${run}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === '*' || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === '*')));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// The blocks under an item, each indented to the item's words, so VimWiki reads them as part of it.
const under = (list, c, width) => asList(list).map((k) => indent(block(k, { ...c, depth: c.depth + 1, item: true }), width)).filter(Boolean);

// - or 1. items, nested by indent; a task list's boxes [ ] and [X]; bold terms as term:: definition.
function list(b, c, ordered) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (!ordered && b.task !== true && items.every(isTerm)) {
    return items.map((it) => `${esc(oneLine(inlineText(itemContent(it))))}:: ${asList(it.children).map((k) => inlineLine(inline(body(k), 0, false, false, true))).join(' ')}`.trimEnd()).join('\n');
  }
  const start = Number.isSafeInteger(b.start) && b.start > 0 ? b.start : 1;
  return items.map((it, i) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '[X] ' : '[ ] ') : '';
    const mark = ordered ? `${start + i}.` : '-';
    const words = indent(para(inline(itemContent(it), 0, false, false, true)), mark.length + 1).trimStart();
    return [`${mark} ${box}${words}`.trimEnd(), ...under(listChildren(it), c, mark.length + 1)].join('\n');
  }).join('\n');
}

// Lines four spaces in: a callout's tone label and title in bold first, a quote's source last.
const quotation = (parts) => indent(join(parts), 4);
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => quotation([para(inline(body(b), 0, false, false, true)), cite ? `— ${esc(oneLine(cite))}` : '']);
const callout = (b, c) => quotation([bold(calloutLabel(b)), para(inline(body(b), 0, false, false, true)), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1 }))]);

// {{{lang with a one-word language, {{{ without; a source line that would close the block gets a space.
// Its last newlines are cut in one pass from the end: /\n+$/ tried each newline of a run as a start,
// so a long run took quadratic time.
function codeBlock(source, lang = '') {
  const all = str(source);
  let end = all.length;
  while (end > 0 && all[end - 1] === '\n') end--;
  const src = all.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim();
  const kept = src.replace(/^([ \t]*)\}\}\}([ \t]*)$/gm, '$1}} }$2');
  return `{{{${/^[\w+#.-]{1,40}$/.test(l) ? l : ''}\n${kept}\n}}}`;
}
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? codeBlock(tex) : inlineMath(tex);
}

// {{src|alt}}; with a caption, the caption in _italic_ under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(b.alt);
  const cap = oneLine(caption);
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const held = esc(alt, 'link');
  const img = alt === '' ? `{{${addr(url)}}}` : held === null ? `{{${addr(url)}}}\n${esc(alt)}` : `{{${addr(url)}|${held}}}`;
  return join([img, cap && `_${esc(cap)}_`]);
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  if (isMap(b.child) && b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  const cap = oneLine(b.caption);
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && `_${esc(cap)}_`]);
}

// | rows, a |---| line after the head row; a caption in _italic_ under the table.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `| ${Array.from({ length: n }, (_, j) => inlineLine(inline(cellContent(r[j] ?? ''), 0, false, false, true))).join(' | ')} |`;
  const rule = `|${Array.from({ length: n }, () => '---').join('|')}|`;
  const cap = oneLine(caption);
  return join([[...(head.length ? [row(head), rule] : []), ...cells.map(row)].join('\n'), cap && `_${esc(cap)}_`]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(note.text) : ''));
// The notes at the end, each [n] and its text: VimWiki has no footnotes, so they are lines.
const noteLines = (list) => list.map((t, i) => `[${i + 1}] ${t ? esc(t, 'piece') : '—'}`).join('\n\n');

// Another block: its plain text as paragraphs, each equation in it kept as `code`.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

const HANDLERS = {
  ...Object.fromEntries(HEADINGS.map((t) => [t, heading])),
  paragraph: (b) => para(inline(body(b), 0, false, false, true)),
  ingress: (b) => para(inline(body(b), 0, false, false, true)),
  eyebrow: (b) => para(inline(body(b), 0, false, false, true)),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => codeBlock(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), codeBlock(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), codeBlock(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), ...asList(fieldOf(b, 'children')).map((k) => block(k, { ...c, depth: c.depth + 1 })), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...asList(fieldOf(b, 'blocks')).map((k) => block(k, { ...c, depth: c.depth + 1 }))]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...asList(t.blocks).map((k) => block(k, { ...c, depth: c.depth + 1 }))]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b, c) => (b === c.notesBlock ? '' : notesOf(b).map((t, i) => `[${i + 1}] ${t ? esc(t, 'piece') : '—'}`).join('\n\n')),
  divider: () => '----',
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
 * The document as a VimWiki page: %title, %date and a :tag: line, a blank line, the blocks, and the
 * notes' texts at the end. `body: true` writes the blocks and notes alone, for a writer that reads only
 * the doc's words, each once.
 */
export function toVimwiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  try {
    const c = { depth: 0, notesBlock };
    const out = join([...all.map((b) => block(b, c)), noteLines(notes)]);
    const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
    const title = isMap(doc) && !Array.isArray(doc) ? oneLine(doc.title) || metaText(meta.title) : '';
    const tags = asList(meta.tags).filter((x) => typeof x === 'string').map((x) => esc(x, 'tag')).filter(Boolean);
    const settings = bare ? [] : [
      title && `%title ${esc(title, 'piece')}`,
      metaText(meta.date) && `%date ${esc(metaText(meta.date), 'piece')}`,
      tags.length ? `:${tags.join(':')}:` : '',
    ].filter(Boolean);
    const page = join([settings.join('\n'), out]);
    return page === '' ? '' : `${page}\n`;
  } finally {
    notes = [];
  }
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is an address VimWiki reads; nothing is read here.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page to browse and edit in Vim, with %title, = headings =, [[links]] and {{images}}', key: 'vimwiki', ending: 'vimwiki', mcp: false, options: [], flags: [],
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
    anchors: { noAnchors: 'the VimWiki writer writes no anchor of its own: a [[#anchor]] link reaches a heading by its words' },
    'block-ids': { noAnchors: 'the VimWiki writer writes no anchor for a block, so no [[#id]] link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{lang with a one-word language, {{{ without, a closing line in the source spaced)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in *bold* over its {{{ block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in {{{ or as its plain text') },
    embeds: { unread: PINNED('links ([[address|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as `code`, a displayed one as its TeX in {{{') },
    escape: { unread: PINNED('escapes (each run of VimWiki markup in doc text inside `code`)') },
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('notes (each [n] marker after a word kept, every note as [n] and its text at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, a caption in _italic_ under it)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item are indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are its [[address|words]] second part") },
    lists: { unread: PINNED('lists (- and 1. nested by indent, [ ] and [X] boxes, term:: definition for bold terms)') },
    marks: { unread: PINNED('marks (*bold* _italic_ ~~strike~~ ^sup^ ,,sub,, `code`; underline has no form)') },
    meta: { unread: PINNED('settings (%title, %date and a :tag: line); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (lines four spaces in, the source on a — line last)') },
    spans: { unread: 'a VimWiki table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in *bold*, each code block in {{{)') },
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
