// SPDX-License-Identifier: Apache-2.0
// toTextile: a PortableDoc document as Textile, the markup Redmine's issues and wikis and several
// older wikis take. h1. to h6. headings with (#id), *bold*, _italic_, -strike-, +inserted+, @code@,
// "words":url links, * and # lists, |_. head| cells, bc. and <pre><code class="lang"> code, bq.
// quotes, !src(alt)! images and the doc's notes as fnN. paragraphs at the end. Each field is read as
// the plain-text writer reads it, as toJira does, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words. Every markup character of the doc's text (* _ - + ^ ~ @ % |
// ! " [ ] { } # < > &) is a character reference, which Textile shows as written; a paragraph whose
// first line would open a block (h1. p. bq. fn1. …) opens with p. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

const ref = (ch) => `&#${ch.codePointAt(0)};`;
// The note numbers a [n] in the text may name, as the doc's notes are written: set for one call.
let live = new Set();
// In one pass: a [n] marker, &, < and >, each markup character, == of notextile, an acronym's
// ( and a (c) (r) (tm) glyph's, and the effect marks this writer uses inside itself. A [n] right
// after a word that names a note stays as written, so Redmine links it to the note.
const MARKUP = /\[(\d+)\]|[&<>*_\-+^~@%|!"[\]{}#]|=(?==)|\((?<=\b[A-Z][A-Z0-9]+\()|\((?=(?:c|r|tm)\))|[\u0001\u0002\u0003]/giu;
const NAMED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\u0001': '', '\u0002': '', '\u0003': '' };
const escRun = (s) =>
  s.replace(MARKUP, (m, n, at) => (n !== undefined && live.has(Number(n)) && /[\p{L}\p{N}_\]]/u.test(s[at - 1] ?? '') ? m : NAMED[m] ?? (m.length === 1 ? ref(m) : m.replace(/\D/g, ref))));
// A web address in text stays as written, so Redmine links it; it ends before what would part it.
const URL_RUN = /https?:\/\/[^\s<>()[\]{}|!"'\\*\u0001\u0002\u0003]+/g;
// In a mark's words it also ends before a _ - or + that import would read as the mark's closer: one before
// a stop, a space, another mark sign or the end, where the mark round the address ends. From there its
// characters are references. One character per step, each class apart from the others: linear, nothing to
// try twice. Out of a mark no closer is looked for, so the address stays whole there.
const MARKED_URL_RUN = /https?:\/\/(?:[^\s<>()[\]{}|!"'\\*_+\-\u0001\u0002\u0003]|[_+-](?=[^\s.,;:!?)\]}"'<|*_+\-@^~\u0001\u0002\u0003]))+/g;
/** Text as Textile shows it as written: each markup character a character reference. `marked`: the words are in a _ - or + mark's. */
const esc = (s, marked = false) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(marked ? MARKED_URL_RUN : URL_RUN)) {
    out += escRun(t.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
  }
  return out + escRun(t.slice(at));
};
// Words on one line: each run of line breaks, tabs and spaces one space, cut at both ends. A no-break
// space (U+00A0, U+202F) or another Unicode space is a character of the words, kept as written: \s
// takes them too, so 10 km in a heading, an item, a cell or an alt read back with a plain space.
const LINE_SPACE = /[ \t\n\v\f\r\u2028\u2029]+/g;
const oneLine = (s) => s.replace(LINE_SPACE, ' ').replace(/^ | $/g, '');
// trim, trimStart and trimEnd for the same characters, walked by hand: a no-break space at an edge, or
// alone, is the words too. /[…]+$/ would try again from each space of a long run inside: a square.
const SPACE = new Set([' ', '\t', '\n', '\v', '\f', '\r', '\u2028', '\u2029']);
const lineStart = (s) => { let i = 0; while (i < s.length && SPACE.has(s[i])) i++; return s.slice(i); };
const lineEnd = (s) => { let j = s.length; while (j > 0 && SPACE.has(s[j - 1])) j--; return s.slice(0, j); };
const lineTrim = (s) => lineEnd(lineStart(s));
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A line that opens a block: a signature with its attributes and one or two dots. fn takes one digit: the
// attributes run takes the rest, where fn\d+ would hand each digit back and forth with it, a square on a long one.
const SIGNATURE = /^(?:h[1-6]|p|bq|bc|pre|notextile|fn\d|table|div|clear)[^\s.]*\.\.?(?:\s|$)/;
// Inline content as one paragraph: its lines kept, a blank one dropped, p. first when it would open a block.
function para(s) {
  const out = s.split('\n').map(lineTrim).filter(Boolean).join('\n');
  return SIGNATURE.test(out) ? `p. ${out}` : out;
}
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A text effect: its marks hug the words, the spaces around them stay outside. \u0001 (\u0003 for a
// link) and \u0002 hold its place until the end, where one that touches a word is put in [ ], as Textile asks.
function effect(m, s, end = m, open = '\u0001') {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${m}${core}${end}\u0002${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');
const OPEN = /[\s(]/;
const CLOSE = /[\s.,;:?)]/;
// What may follow a "words":url link out of [ ]: import reads its address to white space and cuts only
// stops from its end, so anything else after it, :ab or .,b or &amp;, would be read as more of the address,
// and an address that ends in a stop itself, as https://example.com/a. does, would lose that stop.
const ADDRESS_END = /[.,;:!?)']*(?:\s|$)/y;
const STOP_LAST = /[.,;:!?)']$/;
/** Each held effect as written: in [ ] where a word or another effect touches it, innermost first. */
function settle(text) {
  let out = text;
  for (let prev = ''; prev !== out; ) {
    prev = out;
    out = out.replace(/([\u0001\u0003])([^\u0001\u0002\u0003]*)\u0002/g, (_, open, inner, at, s) => {
      const before = s[at - 1];
      const after = at + inner.length + 2;
      ADDRESS_END.lastIndex = after;
      const ends = open === '\u0003' ? !STOP_LAST.test(inner) && ADDRESS_END.test(s) : after === s.length || CLOSE.test(s[after]);
      return (before === undefined || OPEN.test(before)) && ends ? inner : `[${inner}]`;
    });
  }
  return out;
}

/* ── inline ── */

// What would end an address in a link or an image: written as its %XX.
const URL_CHARS = { '(': '%28', ')': '%29', '!': '%21', '*': '%2A' };
const urlEsc = (u) => u.replace(/[\s"<>()[\]{}|!*\u0001\u0002\u0003]/g, (c) => URL_CHARS[c] ?? encodeURIComponent(c));
// "words":url, a section of this doc "words":#id; with no words, the address as written. Words that
// end in a (group) have its ( as a reference, else Textile reads the group as the link's title.
function link(url, label) {
  if (url === null) return label;
  if (label.trim() === '') return url.startsWith('#') ? '' : esc(url);
  return effect('"', `${label.trim().replace(/\((?=[^()]*\)$)/, ref)}":${urlEsc(url)}`, '', '\u0003');
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '*', em: '_', s: '-', u: '+' };
// Inline code on one line: @code@ as written, <code> when it holds an @, else escaped text.
// Code of only spaces is a space, so the words beside it stay apart. A space at an edge of the code
// is kept beside it, outside the marks and link `dress` puts round the code: a, code " b" and c reads
// back a b c, not abc. The one before it is &#32;, never a space: after a stop a space would open
// a block (intro, then h1. and code " b" on the next line) or a cell's attributes (|[@Total@]. [@b@]|).
// The one after it follows the code's closer, never a stop, so it is a space.
function mono(v, dress = (s) => s) {
  const raw = str(v).replace(/[\u0001\u0002\u0003]/g, '');
  const s = oneLine(raw);
  if (s === '') return dress(v === '' ? '' : ' ');
  const lead = SPACE.has(raw[0]) ? '&#32;' : '';
  const trail = SPACE.has(raw[raw.length - 1]) ? ' ' : '';
  const core = !s.includes('@') ? effect('@', s) : /<\/?code/i.test(s) ? esc(s) : `<code>${s.replace(/[&<>]/g, (c) => NAMED[c])}</code>`;
  return `${lead}${dress(core)}${trail}`;
}

// `open`: the mark signs already open round this text. A mark open again inside itself is written once:
// Textile reads _a [_b_] c_ as an italic that ends at the inner closer, with its [ and ] left as words.
function leaf(n, linked, marked, open = '') {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': wraps.push('u'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  const dress = (s) => {
    let out = s;
    for (const w of new Set(wraps)) if (!open.includes(MARKS[w])) out = effect(MARKS[w], out);
    return url === undefined ? out : link(url, out);
  };
  return code ? mono(text, dress) : dress(esc(text, marked || wraps.length > 0));
}

/** Inline content as Textile, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
// `marked`: the nodes are in a mark's words, so an address in them ends before a closer of its (esc).
// `open`: the mark signs already open round them; a mark open again inside itself adds only its words.
function inline(nodes, depth = 0, linked = false, marked = false, open = '') {
  const say = (s) => esc(s, marked);
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return say(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked, marked, open)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked, inMark = marked, inOpen = open) => inline(asList(n.children), depth + 1, inLink, inMark, inOpen);
  const mark = (m) => (open.includes(m) ? kids(linked, true) : effect(m, kids(linked, true, open + m)));
  switch (str(n.type)) {
    case 'text': return leaf(n, linked, marked, open);
    case 'strong': case 'bold': return mark('*');
    case 'em': case 'italic': return mark('_');
    case 'strike': case 's': case 'strikethrough': return mark('-');
    case 'underline': return mark('+');
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return say((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return say(`^${str(n.anchor)}`);
    case 'tag': return say(`#${str(n.name)}`);
    case 'chip': return say([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return say(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, marked, open) : say(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));

// hN(#id). words; an id Textile could not hold whole is left out.
function heading(b) {
  const t = oneLine(inline(body(b)));
  const id = nonblank(b.id);
  return t === '' ? '' : `h${levelOf(b)}${/^[A-Za-z][\w-]*$/.test(id) ? `(#${id})` : ''}. ${t}`;
}

// What cannot sit on a list item's line: more than one line, or a line that opens a block. One letter opens the
// signature and [^\s.]* takes the rest: [a-z]+\d* before it would split a long word every way, a square.
const BLOCKISH = /\n|^(?:[a-z][^\s.]*\.\.? |\||<pre|[*#]+ )/;
// One line an item, * or # for each level; a checklist's box ☐ or ☒. An item's other blocks
// continue its line when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const out = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = lineEnd(`${prefix} ${box}${oneLine(inline(itemContent(it)))}`);
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*#]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` ${s}`;
      else {
        if (line !== '') out.push(line);
        out.push(`\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  return lineTrim(out.join('\n').replace(/\n{3,}/g, '\n\n'));
}

// Textile has no callout: its tone's label (and title) in bold, its content, then every block of its body.
const callout = (b, c) => join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// bc. for one paragraph of code; <pre><code class="lang"> for a language, as Redmine reads it, and
// for code with blank lines <pre>, the source as written in both; else its escaped text. A newline
// right after <pre> is dropped when read, so code that opens with a blank line has one more there.
function code(source, lang) {
  const text = str(source);
  // Its line ends at the end dropped, walked back by hand: /\n+$/ would try every run of them inside the code.
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end--;
  const src = text.slice(0, end).replace(/[\u0001\u0002\u0003]/g, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const pre = !/<\/?(?:pre|code)/i.test(src);
  const lead = src[0] === '\n' ? '\n' : '';
  if (/^[a-z0-9][\w+#.-]*$/.test(l) && pre) return `<pre><code class="${l}">${lead}${src}</code></pre>`;
  if (!/\n[ \t]*\n/.test(src) && !/^\s/.test(src)) return `bc. ${src}`;
  return pre ? `<pre>${lead}${src}</pre>` : lines(esc(src));
}

// Textile has no math: a displayed equation is its TeX as code, an inline one in @ @.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex, '') : inlineMath(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = inline(body(b)).split('\n').map(lineTrim).filter(Boolean).join('\n');
  if (t === '' && !cite) return '';
  return `bq. ${join([t, cite && `— ${esc(oneLine(cite))}`], '\n')}`;
}

// !src(alt)!, with a caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const shown = `!${urlEsc(url)}${alt && `(${esc(alt).replace(/[()]/g, ref)})`}!`;
  return join([shown, cap && effect('_', esc(cap, true))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)), true);
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('_', caption)]);
}

// |_. head|_. head| then |cell|cell|, one row a line; an empty cell holds a space. A cell opening
// with = ( \ or /, which Textile would read as its alignment, class or span, has it as a reference.
const cell = (c) => oneLine(inline(cellContent(c))).replace(/^[=(\\/]/, ref) || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, mark) => `|${Array.from({ length: n }, (_, j) => `${mark}${cell(r[j] ?? '')}`).join('|')}|`;
  return [...(head.length ? [row(head, '_. ')] : []), ...cells.map((r) => row(r, ''))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes, fnN. paragraphs at its end; another footnote block's notes are numbered lines in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : para(notesOf(b).map((t, i) => (t ? `${i + 1}. ${esc(t)}` : '')).join('\n')));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in @ @.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '---',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return lineTrim((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/**
 * The document as Textile: the title as a bold lead line (a doc whose first block is a heading
 * saying it has none), then the blocks, then the doc's footnotes as fnN. paragraphs, so each [n]
 * after a word that names one of them links to it.
 */
export function toTextile(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? notesOf(notesBlock) : [];
  live = new Set(notes.flatMap((t, i) => (t ? [i + 1] : [])));
  try {
    const c = { depth: 0, prefix: '', notesBlock };
    const ends = notes.map((t, i) => (t ? `fn${i + 1}. ${esc(t)}` : ''));
    const out = settle(join([named && !said ? bold(named) : '', ...all.map((b) => block(b, c)), ...ends]));
    return out === '' ? '' : `${out}\n`;
  } finally {
    live = new Set();
  }
}
