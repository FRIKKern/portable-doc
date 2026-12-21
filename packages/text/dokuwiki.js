// SPDX-License-Identifier: Apache-2.0
// toDokuWiki: a PortableDoc document as DokuWiki markup, the text of a page under data/pages/.
//   ====== h1 ====== to == h5 ==          headings, their words as written (DokuWiki reads no markup in them)
//   **b** //i// __u__ ''%%mono%%''        strong, em, underline and code; <del>, <sup> and <sub>
//   [[https://x|words]]  [[.:ns:page|w]]  a safe link; a doc link (./ns/page.json) as its page id from here
//   {{ns:img.png?200|alt}}  {{https://x}} an image: a relative path as a media id, a web one as written
//   two spaces a level, then * or -       list items; ^ head ^ and | cell | table rows
//   <code lang> and <file lang>           code, a terminal's code as a file; > quotes, ---- dividers
//   ((note))                              a footnote at its [n] marker; a note no marker names, a line in place
// A callout is its tone's label in bold, then its content and body, each paragraph a > quote line.
// Doc text DokuWiki would read as markup (** // __ '' [[ {{ (( ~~macros~~ <html> <php> \\ and the rest,
// ^ and | in a cell, a line opening > ^ | == or ----) is wrapped in %% %%, a %% in it as <nowiki>%%</nowiki>,
// so no doc text can embed HTML, PHP or a macro. A link's words and an image's alt are text DokuWiki shows
// as written. Every address passes safeUrl. Nothing is fetched or read; the same doc writes the same text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What the doc's [n] markers may name, the notes written at a marker, and whether text is in a cell: set for one call.
let notes = [];
let used = new Set();
let inCell = false;

const RISK = /%%|\*{2,}|\/{2,}|_{2,}|'{2,}|\[{2,}|\]{2,}|\{{2,}|\}{2,}|\({2,}|\){2,}|~{2,}|\\{2,}|<(?=[A-Za-z/!?])/g;
const CELL_RISK = new RegExp(`${RISK.source}|[|^]+`, 'g');
const wrap = (s) => (s.includes('%') ? `<nowiki>${s}</nowiki>` : `%%${s}%%`);
// A mark's first character ending a run is wrapped too, so it cannot pair with the next run's start:
// a < and php>, a ~ and ~NOTOC~~, a ( and (note)) from two text nodes would be markup again.
const END = /[*/_'[\]{}()~\\%<]$/;
// `closer`: the first character of the closer written after this run, when the run ends a mark's words. The
// spaces ending such a run go outside the mark (effect), so its last other character meets the closer: a bare
// one of the closer's own character is wrapped too, or __a_ __ would be written __a___ and read one early.
function escRun(s, last = false, closer = '') {
  const core = closer ? s.trimEnd() : s;
  const rest = s.slice(core.length);
  let covered = false;
  const out = core.replace(inCell ? CELL_RISK : RISK, (m, at) => {
    if (at + m.length === core.length) covered = true;
    return wrap(m);
  });
  const edge = rest === '' ? END.test(core) : core.at(-1) === closer;
  return (last && !covered && core !== '' && edge ? out.slice(0, -1) + wrap(core.at(-1)) : out) + rest;
}
// A web address in text stays as written, so DokuWiki links it, unless it holds markup of its own.
const URL_RUN = /https?:\/\/[^\s<>()[\]{}|"'\\*^~%]+/g;
const plainUrl = (u) => !/\/\/.*\/\/|__|''/.test(u);
// What is written after a run of text: `close`, the closers of the marks it ends inside (innermost first), then
// the first two characters of `next`, what follows them. A bare address is read on through // and __ closers
// (each mark gives back the one at its very end) and through any character an address holds, so an address
// that ends a run with such a character after its closers would take it: https://a.b/c//x// is one address,
// the italic gone. Such an address is written [[address]] instead, which reads back as the same link.
const NOTHING = { close: '', next: '' };
const GOES_ON = /^(?:[^\s[\]{}|<>"'%*]|%(?!%)|\*(?!\*))/;
const swallows = (after) => !/[^/_]/.test(after.close) && GOES_ON.test(after.next);
// `after` for what comes before a run written as `out` that `after` follows.
const before = (out, after) => (out === '' ? after : { close: '', next: out.length >= 2 ? out.slice(0, 2) : out + `${after.close}${after.next}`.slice(0, 1) });
// An address ending a run that would take what follows, as import reads it bare: its trailing . , : ; ! ? stay
// words after [[address]] (import leaves them out of a bare one too); one of punctuation only past the scheme,
// which import reads as words, is wrapped whole instead, so its // opens no italic and it stays words.
// A [ just before it is wrapped, so it and the [[ never read as [[[.
function heldAddress(u, pre) {
  let end = u.length;
  while (end > 0 && /[.,:;!?]/.test(u[end - 1])) end--;
  if (end <= u.indexOf('://') + 3) return `${pre}${wrap(u)}`;
  return `${pre.endsWith('[') ? `${pre.slice(0, -1)}${wrap('[')}` : pre}[[${u.slice(0, end)}]]${u.slice(end)}`;
}
function escText(t, after = NOTHING) {
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    if (!plainUrl(m[0])) continue;
    const end = m.index + m[0].length;
    const pre = escRun(t.slice(at, m.index));
    out += end === t.length && swallows(after) ? heldAddress(m[0], pre) : pre + m[0];
    at = end;
  }
  return out + escRun(t.slice(at), true, /^[*/_]/.test(after.close) ? after.close[0] : '');
}
/** Text as DokuWiki shows it as written; a [n] after a word that names a note is that note, ((note)). `after`: what follows it, as escText reads it. */
function esc(s, after = NOTHING) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  let last = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(last)) {
      used.add(n);
      const cell = inCell;
      inCell = false;
      out += `((${escText(notes[n - 1])}))`;
      inCell = cell;
    } else out += escText(parts[i], i === parts.length - 1 ? after : { close: '', next: '[' });
    if (parts[i] !== '') last = parts[i].at(-1);
  }
  return out;
}
// Blank lines off the front and spaces off the end; a list's first item keeps its indent.
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A line DokuWiki would open a block with: a quote, a table row, a heading or a rule.
const LINE_START = /^(?:>+|[\^|]+|={2,}|-{4,}(?=\s*$))/;
// Inline content as one paragraph: its lines trimmed (two leading spaces would make code), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim().replace(LINE_START, wrap)).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around words: its marks hug them, the spaces around stay outside.
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

// Words DokuWiki shows as written inside [[ ]] or {{ }}: one line, no closer of their own. A last ] (or }) gets
// a space after it, or it and the closer would read as ]]] and the closer as the ]] one sooner: [[x|a] ]].
const shown = (s, close) => {
  const w = oneLine(str(s)).split(close).join(close.split('').join(' ')).replace(/^\{\{/, '{ {');
  return w.endsWith(close[0]) ? `${w} ` : w;
};
const urlEsc = (u) => u.replace(/[\s"<>[\]{}|]/g, (c) => encodeURIComponent(c));
// A folder path as DokuWiki ids: parts lowercased, what an id cannot hold as _.
const idPart = (p) => p.toLowerCase().replace(/[\s[\]{}|#:?%<>\\"']+/g, '_');
// Every ../ is the first group's, as the regex without (?!\.\.\/) would give it on a match: the path parts could
// take them too, so on a long run that does not match, it would try each split of the run, a square.
const DOC_PATH = /^(?:\.\/)?((?:\.\.\/)*)(?!\.\.\/)((?:[^/?#:]+\/)*)([^/?#:]+)\.json(?:#(.*))?$/i;
/** A doc link (./ns/page.json#part) as its page id from this page's namespace: .:ns:page#part; null for another. */
function pageId(href) {
  const m = DOC_PATH.exec(href);
  if (!m || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/')) return null;
  const up = m[1].length / 3;
  const parts = [...m[2].split('/').filter(Boolean), m[3]].map(idPart);
  return `${up ? '..:'.repeat(up) : parts.length > 1 ? '.:' : ''}${parts.join(':')}${m[4] ? `#${idPart(m[4])}` : ''}`;
}
/**
 * [[target|words]]: a web or mail address as written, a doc link as its page id, a section as #id; else the words.
 * A space at either edge of the words is written beside the link, as import trims the words in [[ ]]: a, a link
 * to " b " and c reads back as a b c, not abc.
 */
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const id = url === null ? pageId(str(href).trim()) : /^https?:/i.test(url) ? urlEsc(url) : /^mailto:[^\s@|\]]+@[^\s@|\]?]+$/i.test(url) ? url.slice(7) : pageId(url) ?? (/^#[\w-]+$/.test(url) ? url : null);
  const w = shown(words, ']]');
  if (id === null) return esc(words);
  if (w === '') return id.startsWith('#') ? '' : `[[${id}]]`;
  const s = str(words);
  return `${/^\s/.test(s) ? ' ' : ''}[[${id}|${w}]]${/\s$/.test(s) ? ' ' : ''}`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**'], em: ['//'], s: ['<del>', '</del>'], u: ['__'], sup: ['<sup>', '</sup>'], sub: ['<sub>', '</sub>'] };
const wrapMark = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);
// `after` inside mark `w`: its closer first.
const inside = (w, after) => ({ close: (MARKS[w][1] ?? MARKS[w][0]) + after.close, next: after.next });
// Code on one line, its words as written: ''%%code%%'', or in <nowiki> when it holds a %%. A space at either
// edge stays in it, as import reads ''%% b %%'' as " b ": a, code " b " and c reads back as a b c, not abc.
// Import reads \\ before a space as a line break even in code, so the literal span ends after such a \\ and
// opens again: ''%%b\\%%%% %%'' reads back as b\\ and the space, not as b and two spaces.
const BREAK = /\\\\(?= )/g;
function mono(v) {
  const s = str(v).replace(/\s+/g, ' ');
  if (s.trim() === '') return v === '' ? '' : ' ';
  if (!s.includes('%%')) return `''%%${s.replace(BREAK, '$&%%%%')}%%''`;
  return s.includes('</nowiki>') ? `''${escRun(s)}''` : `''<nowiki>${s.replace(BREAK, '$&</nowiki><nowiki>')}</nowiki>''`;
}

function leaf(n, linked, after) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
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
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) href = markAttr(m, 'href'); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = href !== undefined ? link(href, text) : code ? mono(text) : esc(text, wraps.reduceRight((a, w) => inside(w, a), after));
  for (const w of wraps) out = wrapMark(w, out);
  return out;
}

/** Inline content as DokuWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. `after`: what
 * is written after it (see NOTHING); a run's pieces are written last to first, so each knows what follows it. */
function inline(nodes, depth = 0, linked = false, after = NOTHING) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP, after);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes), after);
  if (Array.isArray(nodes)) {
    const run = unwrap(nodes);
    const out = new Array(run.length);
    for (let i = run.length - 1, next = after; i >= 0; i--) next = before((out[i] = inline(run[i], depth + 1, linked, next)), next);
    return out.join('');
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (w) => inline(asList(n.children), depth + 1, linked, w ? inside(w, after) : after);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked, after);
    case 'strong': case 'bold': return wrapMark('strong', kids('strong'));
    case 'em': case 'italic': return wrapMark('em', kids('em'));
    case 'strike': case 's': case 'strikethrough': return wrapMark('s', kids('s'));
    case 'underline': return wrapMark('u', kids('u'));
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), after);
    case 'blockref': return esc(`^${str(n.anchor)}`, after);
    case 'tag': return esc(`#${str(n.name)}`, after);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '), after);
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), after);
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, after) : esc(objectText(n), after);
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
// ====== words ======: six = for level 1 down to two for levels 5 and 6. DokuWiki reads a heading's words as written.
function headingLine(words, level) {
  const t = oneLine(words);
  const eq = '='.repeat(Math.max(2, 7 - level));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}
const heading = (b) => headingLine(inlineText(body(b)), levelOf(b));

// One line an item, two spaces a level and * or -; a checklist's box ☐ or ☑. An item's other blocks
// continue its line when they are one plain line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const pad = '  '.repeat(c.level + 1);
  const out = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☑ ' : '☐ ') : '';
    let line = `${pad}${ordered ? '-' : '*'} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (nested && /^ +[*-] /.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!/\n|^(?:<|[>^|]|={2,}|-{4,}|\{\{| )/.test(s)) line += ` ${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  }
  return tidy(out.join('\n').replace(/\n{3,}/g, '\n\n'));
}

const QUOTED = new Set(['paragraph', 'ingress', 'eyebrow']);
// DokuWiki has no callout: its tone's label (and title) in bold, then its content and each paragraph of
// its body as > lines; another block of the body (a list, code) in place between them.
function callout(b, c) {
  const parts = [{ quote: para(inline(body(b))) }];
  for (const k of isMap(b.slots) ? asList(b.slots.body) : []) parts.push(isMap(k) && QUOTED.has(k.type) ? { quote: block(k, { ...c, depth: c.depth + 1, level: 0 }) } : { block: blocks([k], c) });
  const out = [bold(calloutLabel(b))];
  let open = false;
  for (const p of parts) {
    if (p.quote === undefined) out.push(p.block);
    // Paragraphs in a row are one quote, a line each.
    else if (p.quote !== '') out.push(`${open ? out.pop() + '\n' : ''}${p.quote.split('\n').map((l) => `> ${l}`).join('\n')}`);
    open = p.quote !== undefined ? open || p.quote !== '' : p.block === '' && open;
  }
  return join(out);
}

// DokuWiki's other code: each line two spaces in, which it reads as written. Only when every line reads
// back so: no ~~macro~~ (import leaves those out), no line DokuWiki reads as a list item, and a first line
// that opens no other block (a blank, a heading, a divider, <code>, a table row or a quote), tested trimmed
// of every space (\u00a0, \f and the rest) as import tests a heading.
const PRE_UNSAFE = /~~[A-Z][A-Z_]*(?::[^~\n]*)?~~|^[ \t]*[*-](?:[ \t]|$)/m;
const PRE_FIRST_UNSAFE = /^[ \t]*(?:$|[\^|>]|==|<(?:code|file)\b|-{4,}[ \t]*$)/i;
function preformatted(src) {
  const rows = src.split(/\r\n?|\n/);
  if (PRE_FIRST_UNSAFE.test(rows[0].trim()) || rows.some((l) => PRE_UNSAFE.test(l))) return null;
  return rows.map((l) => `  ${l}`).join('\n');
}

// <code lang> (a terminal's <file lang>), the source as written; the other tag when it holds this one's
// closer, so it cannot close early; when it holds both, its lines two spaces in (preformatted), else its
// escaped lines.
function code(source, lang, file = false) {
  // Its line ends at both ends dropped, walked by hand: /\n+$/ would try every run of them inside the code.
  const text = str(source);
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
  let start = 0;
  while (start < end && text.charCodeAt(start) === 10) start++;
  const src = text.slice(start, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const tags = file ? ['file', 'code'] : ['code', 'file'];
  const tag = tags.find((t) => !src.toLowerCase().includes(`</${t}`));
  if (tag === undefined) return preformatted(src) ?? lines(esc(src));
  return `<${tag}${/^[a-z0-9][\w+#.-]*$/.test(l) ? ` ${l}` : ''}>\n${src}\n</${tag}>`;
}

// DokuWiki has no math: a displayed equation is its TeX as code, an inline one as ''code''.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex, '') : mono(tex);
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `> ${l}`).join('\n');
}

// A relative image path as a media id from this page's namespace (img/a.png as img:a.png); a web one as written.
const mediaId = (src) => (/^[a-z][a-z0-9+.-]*:/i.test(src) ? urlEsc(src) : src.replace(/^\.\//, '').split('/').map((p) => (p === '..' ? '..' : idPart(p))).join(':'));
// {{src?width|alt}}, with a caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = shown(b.alt, '}}');
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([oneLine(str(b.alt)), cap].filter(Boolean).join('\n\n')));
  const width = Number.isSafeInteger(b.width) && b.width > 0 && !url.includes('?') ? `?${b.width}` : '';
  return join([`{{${mediaId(url)}${width}${alt && `|${alt}`}}}`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// ^ head ^ head ^ then | cell | cell |, one row a line; an empty cell holds a space (|| would span), and
// a cell of ::: (a row span) is wrapped.
function cell(x) {
  inCell = true;
  try {
    const t = oneLine(inline(cellContent(x)));
    return t === ':::' ? wrap(t) : t;
  } finally {
    inCell = false;
  }
}
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, mark) => `${mark}${Array.from({ length: n }, (_, j) => ` ${cell(r[j] ?? '')} ${mark}`).join('')}`;
  return [...(head.length ? [row(head, '^')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// Another footnote block's notes are numbered lines in place; the doc's are written at their markers.
const footnote = (b, c) => (b === c.notesBlock ? '' : para(notesOf(b).map((t, i) => (t ? `${i + 1}. ${escText(t)}` : '')).join('\n')));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ''code''.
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
  code: (b, c) => code(codeSource(b), fieldOf(b, 'lang'), c.file),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), { ...c, file: true }), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/**
 * The document as a DokuWiki page: the title as its level 1 heading (unless the first block is a heading
 * saying it), then the blocks. Each [n] after a word that names one of the doc's notes is that note,
 * ((note)); a note no marker names is a numbered line where the doc's footnote block stands.
 */
export function toDokuWiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  inCell = false;
  try {
    const c = { depth: 0, level: 0, notesBlock };
    const out = all.map((b) => block(b, c));
    const at = all.indexOf(notesBlock);
    if (at >= 0) out[at] = para(notes.map((t, i) => (t && !used.has(i + 1) ? `${i + 1}. ${escText(t)}` : '')).join('\n'));
    const text = join([named && !said ? headingLine(named, 1) : '', ...out]);
    return text === '' ? '' : `${text}\n`;
  } finally {
    notes = [];
    used = new Set();
    inCell = false;
  }
}
