// SPDX-License-Identifier: Apache-2.0
// toAsciiDoc: a PortableDoc document as AsciiDoc that Asciidoctor and Antora build, and that
// fromAsciiDoc (asciidoc-import.js) reads back. Each field is read as the plain-text writer reads
// it, as toOrg does, so the word test (writers-keep-words.test.mjs) holds this writer to the same
// words. Text AsciiDoc would read as markup is escaped only where it would be read so, since
// Asciidoctor shows a backslash it does not need: a backslash before a mark that could open a span
// (* _ ` # + ^ ~), an attribute reference, a cross reference, an anchor, an inline macro, an
// entity or a (C); {empty} before a line that would open a block, and between the colons of a
// term:: line.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const WORD = /[\p{L}\p{N}_]/u;
const MACRO = /(?:link|mailto|xref|image|footnote|footnoteref|kbd|btn|menu|pass|stem|latexmath|asciimath|anchor|indexterm2?|icon):[^\s[]*\[|(?:https?|ftp|irc):\/\/[^\s[\]<>]*\[/iy;
const ATTR_REF = /\{\w[\w-]*(?::[^}\n]*)?\}/y;
const ENTITY = /&(?:[a-zA-Z][a-zA-Z]+\d{0,2}|#\d{2,6}|#x[\da-fA-F]{3,5});/y;
const REPLACED = /\((?:C|R|TM)\)/y;
const TERM = /(?::{2,4}|;;)(?=\s|$)/y;
const SCRIPT = { '^': /[^\s^]+\^/y, '~': /[^\s~]+~/y };

/** Whether a `ch` from `from` on could close a span: no space before it, no word after it. */
function closes(s, ch, from) {
  for (let j = s.indexOf(ch, from); j !== -1; j = s.indexOf(ch, j + 1)) if (!/\s/.test(s[j - 1]) && !WORD.test(s[j + 1] ?? '')) return true;
  return false;
}

/** Text as AsciiDoc shows it as written. */
function esc(s) {
  const at = (re, i) => ((re.lastIndex = i), re.test(s));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const [ch, prev, next] = [s[i], s[i - 1] ?? ' ', s[i + 1] ?? ''];
    const mark = '*_`#+'.includes(ch);
    if (mark && next === ch && s.indexOf(ch + ch, i + 2) !== -1) {
      out += `\\${ch}${ch}`;
      i++;
      continue;
    }
    const opens = mark && !/[\p{L}\p{N}_;:}]/u.test(prev) && next !== '' && !/\s/.test(next) && closes(s, ch, i + 2);
    if (
      opens ||
      (Object.hasOwn(SCRIPT, ch) && at(SCRIPT[ch], i + 1)) ||
      (ch === '{' && at(ATTR_REF, i)) ||
      (ch === '<' && next === '<' && /[\w#"/.:{]/.test(s[i + 2] ?? '')) ||
      (ch === '[' && next === '[') ||
      (ch === '&' && at(ENTITY, i)) ||
      (ch === '(' && (at(REPLACED, i) || (next === '(' && s.indexOf('))', i + 2) !== -1))) ||
      (/[a-z]/i.test(ch) && !WORD.test(prev) && at(MACRO, i))
    ) out += '\\';
    out += ch;
    if ((ch === ':' || ch === ';') && /\S/.test(prev) && at(TERM, i)) out += '{empty}';
  }
  return out;
}

// A line that would open a block: a heading, list item, block title, attribute or anchor line,
// comment, attribute entry, rule, quote, admonition, directive or block macro, fence or delimiter.
const START = /^(?:[=#]+\s|[*.]+\s|-\s|\d+[.)]\s|[a-z][.)]\s|[ivx]+\)\s|<\d+>|\.\S|\[.*\]$|\/\/|:!?[\w-]+!?:(?:\s|$)|'''|<<<|>(?:\s|$)|(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s|[a-z][\w-]*::|`{3}|\+$|\|===|[-*](?: ?[-*]){2,}$|(?:-{2,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,})$)/i;
const atStart = (l) => (START.test(l) ? `{empty}${l}` : l);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A paragraph's lines, each guarded at its start, parted by AsciiDoc's + line break.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter((l) => l !== '').join(' +\n');
// Blocks under a list item are joined by a + so they stay in it.
const gap = (c) => (c.item ? '\n+\n' : '\n\n');
const refText = (s) => s.replace(/\{(?=\w[\w-]*(?::[^}\n]*)?\})/g, '\\{');
const attrText = (s) => refText(s.replace(/"/g, '\\"'));
const isList = (b) => isMap(b) && LIST_TYPES.includes(str(b.type));

/** Words between a marker pair, the run's own edge spaces outside them. */
function wrap(open, s, close = open) {
  const [lead] = /^\s*/.exec(s);
  const core = s.slice(lead.length).trimEnd();
  return core === '' ? s : `${lead}${open}${core}${close}${s.slice(lead.length + core.length)}`;
}

// Inline code as `code`; as `+code+`, shown as written, when it holds markup; with a +, escaped.
function verbatim(s) {
  const t = s.replace(/\s+/g, ' ');
  if (t.trim() === '') return esc(t);
  if (!/[`*_#+^~{<[&(\\:;'"]/.test(t)) return wrap('`', t);
  return t.includes('+') ? wrap('`', esc(t)) : wrap('`+', t, '+`');
}

/** A delimited block: its delimiter made longer than any line of it that would close it. */
function fence(ch, inner, min = 4) {
  const lines = new Set(inner.split('\n').map((l) => l.trimEnd()));
  let n = min;
  while (lines.has(ch.repeat(n))) n++;
  return inner === '' ? `${ch.repeat(n)}\n${ch.repeat(n)}` : `${ch.repeat(n)}\n${inner}\n${ch.repeat(n)}`;
}

const blockTitle = (s) => {
  const t = esc(oneLine(str(s)));
  return `.${/^[.\s]/.test(t) ? '{empty}' : ''}${t}`;
};

/* ── links and inline ── */

// #id in the doc as <<id,words>>; another address as link:url[words], its words quoted when they hold an =.
function link(href, words, linked) {
  const url = safeUrl(href);
  if (url === null || linked) return words;
  const w = words.replace(/(?<!\\)\]/g, '\\]');
  const id = url.startsWith('#') ? url.slice(1) : '';
  if (/^[A-Za-z_][\w:.-]*$/.test(id) && !w.includes('>')) return w.trim() === '' ? `<<${id}>>` : `<<${id},${w}>>`;
  const target = /[\s[\]{}]/.test(url) ? encodeURI(url) : url;
  return `link:${target}[${w.includes('=') ? `"${w.replace(/"/g, '\\"')}"` : w}]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => str((isMap(m) && isMap(m.attrs) ? m.attrs[k] : undefined) ?? (isMap(m) ? m[k] : ''));
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** Prose: a footnote marker [n] the doc's notes hold is the note, as footnote:[text], in its place. */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      c.seen.used.add(n);
      return `footnote:[${esc(c.notes[n - 1]).replace(/\]/g, '\\]')}]`;
    })
    .join('');

function leaf(n, c, linked) {
  let t = leafValue(n);
  const f = new Set();
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': f.add('*'); break;
      case 'italic': case 'em': f.add('_'); break;
      case 'underline': f.add('u'); break;
      case 'strike': case 's': case 'strikethrough': f.add('s'); break;
      case 'code': f.add('code'); break;
      case 'link': if (i === firstLink && !linked) url = markAttr(m, 'href'); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = f.has('code') ? verbatim(t) : prose(t, c);
  if (f.has('s')) out = wrap('[.line-through]#', out, '#');
  if (f.has('u')) out = wrap('[.underline]#', out, '#');
  if (f.has('_')) out = wrap('_', out);
  if (f.has('*')) out = wrap('*', out);
  return url === undefined ? out : link(url, out, linked);
}

/** Inline content as AsciiDoc, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return wrap('*', kids());
    case 'em': case 'italic': return wrap('_', kids());
    case 'underline': return wrap('[.underline]#', kids(), '#');
    case 'strike': case 's': case 'strikethrough': return wrap('[.line-through]#', kids(), '#');
    case 'code': return verbatim(codeValue(n));
    case 'link': return link(str(n.href), kids(true), linked);
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: return asList(n.children).length || 'content' in n ? kids() : esc(objectText(n));
  }
}

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

// == to ======, as Asciidoctor's h2 to h6 (= is the doc's title, so a level 1 is == too); an id as
// its [[id]] anchor. Inside a list or a block AsciiDoc has no section: the words in bold.
function heading(b, c, fixed) {
  let t = oneLine(inline(body(b), c));
  if (t === '') return '';
  if (c.nested) return para(wrap('*', t));
  if (/\s=+$/.test(t)) t += '{empty}';
  const id = oneLine(nonblank(b.id));
  return join([/^[A-Za-z_:][\w:.-]*$/.test(id) ? `[[${id}]]` : '', `${'='.repeat(Math.max(2, levelOf(b, fixed)))} ${t}`], '\n');
}

// * or . items, nested by marker count (five at most); [x] and [ ] boxes; a start other than 1 as
// [start=N] on a first-level list. Blocks under an item join it with a +.
function list(b, c, ordered = b.ordered === true) {
  const task = b.task === true;
  const lvl = c.lvl + 1;
  const mark = (ordered && !task ? '.' : '*').repeat(Math.min(lvl, 5));
  const start = ordered && !task && Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const inner = { ...c, depth: c.depth + 1, nested: true, item: true, lvl };
  const items = asList(b.items).map((it) => {
    const box = task ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    let words = oneLine(inline(itemContent(it), c));
    if (!box && /^\[[ xX*]\](?:\s|$)/.test(words)) words = `{empty}${words}`;
    const kids = listChildren(it).map((k) => [k, block(k, inner)]).filter(([, s]) => s !== '');
    return [`${mark} ${box}${words || '{empty}'}`, ...kids.map(([k, s]) => (isList(k) ? s : `+\n${s}`))].join('\n');
  });
  return join([lvl === 1 && start !== 1 ? `[start=${start}]` : '', items.join('\n')], '\n');
}

// AsciiDoc's five admonitions; another tone takes the nearest. One with a title or a body is a delimited block.
const KINDS = { note: 'NOTE', info: 'NOTE', tip: 'TIP', success: 'TIP', hint: 'TIP', warning: 'WARNING', warn: 'WARNING', important: 'IMPORTANT', caution: 'CAUTION', danger: 'CAUTION', error: 'CAUTION' };
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const kind = Object.hasOwn(KINDS, tone) ? KINDS[tone] : 'NOTE';
  const title = oneLine(nonblank(b.title));
  const lead = para(inline(body(b), c));
  const rest = blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  if (!title && !rest && lead) return `${kind}: ${lead}`;
  return join([title && blockTitle(title), `[${kind}]`, fence('=', join([lead, rest]))], '\n');
}

// A line Asciidoctor would run as a preprocessor directive, even in a listing, gets a backslash.
const DIRECTIVE = /^(?=(?:include|ifdef|ifndef|ifeval|endif)::\S*\[.*\]$)/gm;
function code(source, lang) {
  const src = source.replace(/\n+$/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return join([l && `[source,${l}]`, fence('-', src.replace(DIRECTIVE, '\\'))], '\n');
}

// [stem] ++++ displayed, stem:[…] inline; the doc's header says the TeX is latexmath.
function math(tex, display, c) {
  const t = str(tex).trim();
  if (t === '') return '';
  c.seen.stem = true;
  return display ? `[stem]\n${fence('+', t.replace(DIRECTIVE, '\\'))}` : `stem:[${t.replace(/\]/g, '\\]')}]`;
}

// image::src[alt,width,height] under a .Caption title; an unsafe address is its words only.
function image(b, caption = '') {
  const url = safeImageUrl(b.src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return para(esc(join([alt, cap], '\n')));
  const size = (k) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? str(b[k]).trim() : '');
  const words = /[,"=\]]|^\s/.test(alt) ? `"${attrText(alt)}"` : attrText(alt);
  const attrs = [words, size('width'), size('height')].join(',').replace(/,+$/, '');
  return join([cap && blockTitle(cap), `image::${/[\s[\]{}]/.test(url) ? encodeURI(url) : url}[${attrs}]`], '\n');
}

// |=== rows of | cells, a blank line under the head row; [cols] right-aligns a num column. A cell
// ending in what reads as the next cell's spec (a, 2+, .^) gets {empty} after it.
const SPEC = /(?:^|\s)(?=\S)(?:\d+\*)?(?:\d*(?:\.\d+)?\+)?[<^>]?(?:\.[<^>])?[adehlmsv]?$/;
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (x) => oneLine(inline(cellContent(x ?? ''), c)).replace(/\|/g, '\\|').replace(SPEC, '$&{empty}');
  const row = (r) => Array.from({ length: n }, (_, j) => `| ${cell(r[j])}`.trimEnd()).join(' ');
  const types = Array.from({ length: n }, (_, j) => [asList(b.columns)[j], asList(b.cols)[j]].map((x) => (isMap(x) ? str(x.type) : '')).find(Boolean) ?? '');
  const cols = types.includes('num') ? `cols="${types.map((t) => (t === 'num' ? '>' : '<')).join(',')}"` : '';
  const attrs = join([cols, head.length ? 'options="header"' : ''], ',');
  return join([attrs && `[${attrs}]`, ['|===', ...(head.length ? [row(head), ''] : []), ...cells.map(row), '|==='].join('\n')], '\n');
}

// The doc's notes are footnote:[…] at their markers; another footnote block's notes are shown in place.
function footnote(b, c) {
  if (b === c.notesBlock) return '';
  return join(asList(b.notes).map((note, i) => (isMap(note) && oneLine(str(note.text)) ? para(`[${i + 1}] ${esc(oneLine(str(note.text)))}`) : '')), gap(c));
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  return t === '' && !cite ? '' : join([`[quote${cite ? `,"${attrText(oneLine(cite))}"` : ''}]`, fence('_', t)], '\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as stem:[…].
const fallback = (b, c) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p.trim()))), gap(c)), (tex) => math(tex, false, c));
const label = (s) => (nonblank(s) ? para(wrap('*', esc(oneLine(str(s))))) : '');

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([label(t.label), code(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language || t.lang)], gap(c))), gap(c)),
  diff: (b, c) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')], gap(c)),
  terminal: (b, c) => join([label(b.title), blocks(asList(fieldOf(b, 'children')), c, false), para(esc(str(b.footer)))], gap(c)),
  equation: (b, c) => math(b.tex, b.display === true, c),
  expandable: (b, c) => join([nonblank(b.summary) ? blockTitle(b.summary) : '', '[%collapsible]', fence('=', blocks(asList(fieldOf(b, 'blocks')), c))], '\n'),
  image: (b) => image(b),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c, false) : '', para(wrap('_', esc(oneLine(str(b.caption)))))], gap(c))),
  table,
  footnote,
  divider: () => "'''",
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

/** Blocks in order; two lists side by side get a // comment line between, else AsciiDoc reads one list. */
function seq(list, c) {
  const out = [];
  let last = false;
  for (const b of asList(list)) {
    const s = block(b, c);
    if (s === '') continue;
    if (last && isList(b) && !c.item) out.push('//');
    out.push(s);
    last = isList(b);
  }
  return out.join(gap(c));
}

/** Blocks one level below the context's; inside a delimited block (`fresh`), lists start again at the first level. */
const blocks = (list, c, fresh = true) => seq(list, { ...c, depth: c.depth + 1, nested: true, ...(fresh ? { item: false, lvl: 0 } : {}) });

// A meta value as one line: a string, or a list of strings or of { name }.
const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));

/**
 * The document as AsciiDoc: = title, :lang:, :author: and :revdate: from the doc and its meta, and
 * :stem: latexmath when it holds an equation; then the blocks; then any note no marker shows.
 */
export function toAsciiDoc(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, nested: false, item: false, lvl: 0, notes, notesBlock, seen: { stem: false, used: new Set() } };
  const text = join([seq(all, c), ...notes.map((t, i) => (t === '' || c.seen.used.has(i + 1) ? '' : para(`[${i + 1}] ${esc(t)}`)))]);
  const entry = (k, v) => (v === '' ? '' : `:${k}: ${v}`);
  const title = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const head = join([
    title && `= ${esc(title)}`,
    entry('lang', metaText(meta.lang).replace(/[^\w-]/g, '')),
    entry('author', refText(metaText(meta.author))),
    entry('revdate', refText(metaText(meta.date))),
    c.seen.stem ? ':stem: latexmath' : '',
  ], '\n');
  const out = join([head, text]);
  return out === '' ? '' : `${out}\n`;
}
