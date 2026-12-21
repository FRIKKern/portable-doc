// SPDX-License-Identifier: Apache-2.0
// toCreole: a PortableDoc document as WikiCreole 1.0, the common markup many wikis take. = to ======
// headings, **bold**, //italic//, {{{code}}} (##code## when it holds }}}), __underline__ ^^sup^^ ,,sub,,
// where the doc has them, [[url|words]] links and [[page]] for another doc, {{src|alt}} images, * and # lists, |= head cells,
// {{{ }}} code blocks, \\ breaks, ---- and the doc's notes as a numbered list at the end. Each field is
// read as the plain-text writer reads it, as toTextile does, so the word test holds this writer to the
// same words. Text Creole would read as markup gets its ~ escape: every ~, | and \, each character of a
// run of two or more markup characters (** // [[ {{ }}} ,, and so on), one at either end of a run of
// text, a line opening with = * # | or ----, a = ending a heading, a : just before a // mark, which
// Creole would read as an address's (http://), and a lone , or ^ just before a , or ^ (a ,, or ^^ mark's),
// which would join it. Nothing is fetched or read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// In one pass: ~ | and \, a run of two or more of one markup character, and where a mark this
// writer puts beside a run of text could join it: a * / _ { or } at either end, a ] at its start
// (after a link's ]]) and a [ at its end (before a link's [[).
const MARKUP = /[~|\\]|([*/[\]{}^,_#<>])\1+|^[*/\]{}_]|[*/[{}_]$/g;
const escRun = (s) => s.replace(MARKUP, (m) => m.replace(/./gs, '~$&'));
// A web address in text stays as written, so the wiki links it; it ends before what would part it.
const URL_RUN = /https?:\/\/[^\s<>"'[\]{}|~\\*]+/g;
// The mark runs an address can hold, each of which Creole reads as a mark once it closes after it.
const URL_MARKS = new Set(['//', '__', '^^', ',,', '##']);
// While a block is written again (settled), the mark runs that close somewhere in it: an address in its
// text ends before the first of them, and that run and the rest are escaped words.
let cutAt = null;
function address(u) {
  if (cutAt) {
    // The // of an address's :// is never a mark.
    for (let j = u.indexOf('://') + 3; j + 1 < u.length; j++) {
      const two = u.slice(j, j + 2);
      if (cutAt.has(two) && !(two === '//' && u[j - 1] === ':')) return u.slice(0, j);
    }
  }
  return u;
}
/** Text as Creole shows it as written: a ~ before each character it would read as markup. */
const esc = (s) => {
  const t = str(s);
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    const u = address(m[0]);
    out += escRun(t.slice(at, m.index)) + u;
    at = m.index + u.length;
  }
  return out + escRun(t.slice(at));
};
// The mark runs `s` holds twice or more, an address's :// (an unescaped : before it) left out: only
// those can close after an address's run.
function closing(s) {
  const seen = new Map();
  for (let j = 0; j + 1 < s.length; j++) {
    const two = s.slice(j, j + 2);
    if (URL_MARKS.has(two) && !(two === '//' && s[j - 1] === ':' && s[j - 2] !== '~')) seen.set(two, (seen.get(two) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n > 1).map(([two]) => two));
}
// What `write` writes, and when it holds an address and a mark run that closes, written again with every
// address in text ending before that run: the wiki would read the run as a mark and part the address's
// words. A run that closes nowhere stays the address's (https://example.com/a//b).
function settled(write) {
  const out = write();
  if (!out.includes('://')) return out;
  const runs = closing(out);
  if (runs.size === 0) return out;
  cutAt = runs;
  try {
    return write();
  } finally {
    cutAt = null;
  }
}
// A line that would open a heading, a list, a table or a rule shows its first character as written.
// A ** or ## there is this writer's bold or code: the doc's own ** and ## are escaped already.
const atStart = (l) => l.replace(/^(?:[=|]|#(?!#)|\*(?!\*)|-{4})/, '~$&');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: each line guarded, a blank one dropped, \\ breaking them.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\\\\\n');
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A : just before a // mark, which Creole would read as an address's (http://), gets its ~. The : this
// writer leaves at the end of written words is never escaped already: esc doubles every ~ before it.
const colon = (s) => (s.endsWith(':') ? `${s.slice(0, -1)}~:` : s);
// A lone `c` ending written words, just before a `c` that follows, would join it into a mark run: it gets
// its ~. One a ~ escapes already, or ending a mark run (a mark this writer wrote inside), stays.
function edge(s, c) {
  if (!s.endsWith(c) || s.endsWith(c + c)) return s;
  let k = s.length - 1;
  while (k > 0 && s[k - 1] === '~') k--;
  return (s.length - 1 - k) % 2 === 1 ? s : `${s.slice(0, -1)}~${c}`;
}
// A lone , ^ or # ending written words, just before a , ^ or # that follows (a ,, ^^ or ## mark's, or the
// words after), would join it into a mark run: it gets its ~.
const lone = (s, c) => (c === ',' || c === '^' || c === '#' ? edge(s, c) : s);
// A text effect: its marks hug the words, the spaces around them stay outside. The words' last
// character, once the spaces are off, can be the closer's own (italic a/ then a space, bold a* then a
// space): esc saw a space after it, so it is escaped here, or ** // __ would read one character early.
function effect(m, s, end = m) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  const words = edge(core, end[0]);
  return `${s.slice(0, lead)}${m}${end === '//' ? colon(words) : words}${end}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s|[\]{}~\\]/g, (c) => encodeURIComponent(c));
// Another doc beside this one, a relative .json: its page name, the .json and any #part dropped.
const DOC = /^(?:\.\/)?([^?#:]*\.json)(?:#.*)?$/i;
// [[url|words]] for an address, [[page]] (or [[page|words]]) for another doc; a section of this doc,
// or an address safeUrl refuses, is its words, as Creole has no anchors.
function link(href, label) {
  // A ] ending the words, unless a ~ escapes it, would join the ]] that ends the link.
  const words = label.trim().replace(/(?<=(?:^|[^~])(?:~~)*)\]$/, '~]');
  const doc = DOC.exec(str(href).trim());
  if (doc) {
    const page = doc[1].split('/').pop().replace(/\.json$/i, '').replace(/[[\]{}|~\\]/g, '').trim();
    if (page === '') return label;
    return words === '' || words === esc(page) ? `[[${page}]]` : `[[${page}|${words}]]`;
  }
  const url = safeUrl(href);
  if (url === null || url.startsWith('#')) return label;
  return `[[${urlEsc(url)}${words === '' ? '' : `|${words}`}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '**', em: '//', u: '__', sup: '^^', sub: ',,' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
// Inline code on one line in {{{ }}}, as written; code holding }}}, which would end it early, is
// ##mono## with its markup escaped, a # at either end too, so it reads back as code, not plain words.
// Its spaces and tabs stay as written, each line break a space. In {{{ }}}, which the import reads as
// written, the white space at either end stays inside too; in ##mono##, which the import trims as a
// mark, it goes outside, as an effect's does. Code of only spaces is a space, so the words beside it
// stay apart.
function mono(v) {
  const line = str(v).replace(/\r\n?|\n/g, ' ');
  if (line.trim() === '') return v === '' ? '' : ' ';
  if (!line.includes('}}}')) return `{{{${line}}}}`;
  const core = line.trim();
  const lead = line.length - line.trimStart().length;
  const words = edge(escRun(core), '#');
  return `${line.slice(0, lead)}##${words.startsWith('#') ? '~' : ''}${words}##${line.slice(lead + core.length)}`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  // Creole 1.0 has no strike: struck words are written as they are.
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
  let out = code ? mono(text) : esc(text);
  for (const w of wraps) out = effect(MARKS[w], out);
  return url === undefined ? out : link(url, out);
}

/** Inline content as Creole, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) {
    const parts = unwrap(nodes).map((n) => inline(n, depth + 1, linked));
    // Words ending in : before a // that opens italics: the : gets its ~; one ending in a lone , or ^
    // before a , or ^ (a ,, or ^^ that opens sub or sup), its ~.
    let last = -1;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === '') continue;
      if (last >= 0) parts[last] = parts[i].startsWith('//') ? colon(parts[last]) : lone(parts[last], parts[i][0]);
      last = i;
    }
    return parts.join('');
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), depth + 1, inLink);
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return effect(MARKS[MARK_OF[type]], kids());
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'strike': case 's': case 'strikethrough': return kids();
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(str(n.href), kids(true));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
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
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));

// A = that opens the words, and each of the run that ends them, which Creole would take as a heading's
// mark, gets its ~. A walk back from the end finds the run: /=+$/ retries from each = of a long run
// that more words follow, a square.
function headingEnds(t) {
  let k = t.length;
  while (k > 0 && t.charCodeAt(k - 1) === 61) k--;
  const head = k > 0 && t[0] === '=' ? `~${t.slice(0, k)}` : t.slice(0, k);
  return head + '~='.repeat(t.length - k);
}

// = to ======; a = that opens or ends the words is escaped.
function heading(b) {
  const t = headingEnds(oneLine(inline(body(b))));
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t}`;
}

// What cannot sit on a list item's line: more than one line, or a line that opens a block.
const BLOCKISH = /\n|^(?:=|\{\{\{|\||----|[*#]+ )/;
// One line an item, * or # for each level; a checklist's box ☐ or ☒. An item's other blocks
// continue its line after a \\ break when they are one line, else follow the list on their own.
function list(b, c, ordered = b.ordered === true) {
  const prefix = `${c.prefix}${ordered ? '#' : '*'}`;
  const out = [];
  for (const it of asList(b.items)) {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    let line = `${prefix} ${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, prefix: nested ? prefix : '' });
      if (s === '') continue;
      if (nested && /^[*#]/.test(s)) {
        if (line !== '') out.push(line);
        line = s;
      } else if (!BLOCKISH.test(s)) line += ` \\\\ ${s}`;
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

// Creole has no callout: its tone's label (and title) in bold on a line, its content, then every block of its body.
const callout = (b, c) => join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// The source as written between {{{ and }}} on lines of their own. A line opening with }}} would close
// it early: it gets one more space before it, which Creole takes away again.
// The line ends after it go by a walk back from its end: /\n+$/ retries from each break of a long run
// inside the source, a square.
function code(source) {
  const s = str(source);
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  const src = s.slice(0, end);
  return src.trim() === '' ? '' : `{{{\n${src.replace(/^(?=[ \t]*\}\}\})/gm, ' ')}\n}}}`;
}

// Creole has no math: a displayed equation is its TeX as a code block, an inline one in {{{ }}}.
const inlineMath = (tex) => mono(tex);
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex) : inlineMath(tex);
}

// Creole 1.0 has no quote: its words in quotation marks, as plain text writes them, the source after a dash.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  if (t === '' && !cite) return '';
  return [t && `“${t}”`, cite && `— ${esc(oneLine(cite))}`].filter(Boolean).join('\\\\\n');
}

// {{src|alt}}; with a caption, the caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  return join([`{{${urlEsc(url)}${alt && `|${esc(alt)}`}}}`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// |=head|=head| then |cell|cell|, one row a line; an empty cell holds a space, and a cell's own
// opening = is escaped, as Creole would read it as a head cell.
const cell = (x) => oneLine(inline(cellContent(x))).replace(/^=/, '~=') || ' ';
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, mark) => `|${Array.from({ length: n }, (_, j) => `${mark}${cell(r[j] ?? '')}`).join('|')}|`;
  return [...(head.length ? [row(head, '=')] : []), ...cells.map((r) => row(r, ''))].join('\n');
}

// The notes as a # list, which Creole numbers itself: an empty note keeps its place with a dash.
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `# ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes are written at its end; another footnote block's notes are written in place.
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in {{{ }}}.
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
  code: (b) => code(codeSource(b)),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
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
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, prefix: '' })));

/**
 * The document as WikiCreole 1.0: the title as a bold lead line (a doc whose first block is a
 * heading saying it has none), then the blocks, then the doc's footnotes as a numbered list.
 */
export function toCreole(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const c = { depth: 0, prefix: '', notesBlock };
  const out = join([settled(() => (named && !said ? bold(named) : '')), ...all.map((b) => settled(() => block(b, c))), settled(() => (notesBlock ? noteList(notesOf(notesBlock)) : ''))]);
  return out === '' ? '' : `${out}\n`;
}
