// SPDX-License-Identifier: Apache-2.0
// toMan: a PortableDoc document as a roff man page (the man(7) macros; tables through tbl). Each
// field is read as the plain-text writer reads it, as toConfluence does, so the word test
// (writers-keep-words.test.mjs) holds this writer to the same words. A backslash is written
// \[rs], a hyphen \-, and a line that would open with . or ' gets \& first, so man shows the text
// as written; fonts are \f[B], \f[I] and \f[R], the bracket form groff and mandoc both read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { toneLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// A no-break space is written \~, so the line ends trimmed and the runs of white space folded leave it as it is.
const esc = (s) => str(s).replace(/[\\\u00A0-]/g, (c) => (c === '\\' ? '\\[rs]' : c === '-' ? '\\-' : '\\~'));
// Blank, and trimmed, by roff's own white space only: a no-break space is a character. The trim walks in from
// each end, so a long run of spaces inside is passed over once.
const blank = (s) => !/[^ \t\n\r\f\v]/.test(s);
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v';
const trimPlain = (s) => {
  let from = 0;
  let to = s.length;
  while (from < to && isSpace(s[from])) from++;
  while (to > from && isSpace(s[to - 1])) to--;
  return s.slice(from, to);
};
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// Lines of filled text: trimmed, blank ones dropped, and a line opening with . or ' made text.
const text = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/^[.']/.test(l) ? `\\&${l}` : l)).join('\n');
const join = (parts) => parts.filter((p) => p !== '').join('\n');
const para = (s) => (text(s) === '' ? '' : `.PP\n${text(s)}`);
const paras = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A macro's argument, quoted.
const arg = (s) => `"${s.replace(/"/g, '\\[dq]')}"`;
// A font laid over the one around it: B inside I is BI, roff's bold italic.
const over = (cur, f) => ['B', 'I'].filter((x) => cur.includes(x) || f.includes(x)).join('');
// Words in font f, then back to the font around them (`cur`, roman when none). A font already on is not written again.
const font = (f, s, cur = '') => (s.trim() === '' || over(cur, f) === cur ? s : `\\f[${over(cur, f)}]${s}\\f[${cur || 'R'}]`);

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in roff ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// A link is its words, then its address in angle brackets; an anchor in the doc is its words alone.
const href = (url, label) => (url === null || url.startsWith('#') ? label : label.trim() === '' ? `<${esc(url)}>` : `${label} <${esc(url)}>`);

function leaf(n, linked, cur) {
  let t = leafValue(n);
  let f = '';
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': case 'code': f = f.includes('B') ? f : `B${f}`; break;
      case 'italic': case 'em': case 'underline': f = f.includes('I') ? f : `${f}I`; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  const out = f ? font(f, esc(t), cur) : esc(t);
  return url === undefined ? out : href(url, out);
}

/** Inline content as roff, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH; `cur` is the font around it. */
function inline(nodes, depth = 0, linked = false, cur = '') {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, depth + 1, linked, cur)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked, f = '') => inline(asList(n.children), depth + 1, inLink, over(cur, f));
  switch (str(n.type)) {
    case 'text': return leaf(n, linked, cur);
    case 'strong': case 'bold': return font('B', kids(linked, 'B'), cur);
    case 'em': case 'italic': case 'underline': return font('I', kids(linked, 'I'), cur);
    case 'code': return font('B', esc(codeValue(n)), cur);
    case 'link': return linked ? kids() : href(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return esc(trimPlain(str(n.alias) || inlineText(n.children) || str(n.target)));
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, cur) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};
const FIXED = { h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(FIXED, b.type));
const isH1 = (b) => isHeading(b) && levelOf(b, FIXED[b.type]) === 1;

// h1 and h2 are sections (.SH), deeper ones subsections (.SS).
function heading(b, fixed) {
  const t = oneLine(inline(body(b)));
  return t === '' ? '' : `${levelOf(b, fixed) <= 2 ? '.SH' : '.SS'} ${arg(t)}`;
}

function list(b, c, ordered = b.ordered === true) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  const item = (it, i) => {
    const mark = b.task === true ? (isMap(it) && it.checked === true ? '[x]' : '[ ]') : ordered ? `${start + i}.` : '\\[bu]';
    const kids = blocks(listChildren(it), c);
    return join([`.IP ${arg(mark)} 4`, text(inline(itemContent(it))), kids && `.RS\n${kids}\n.RE`]);
  };
  return join(asList(b.items).map(item));
}

// Indented: the tone in bold (and the title), the content, then every block of the body. Written
// even when both are empty, so each part's words are in the whole once.
function callout(b, c) {
  const lead = [toneLabel(b.tone), oneLine(nonblank(b.title))].filter(Boolean).join(': ');
  return join(['.RS', '.PP', font('B', esc(lead)), text(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c), '.RE']);
}

// Lines as written, not filled: .nf/.fi inside .EX/.EE, which groff and mandoc set as an example.
const lines = (s) => s.split('\n').map((l) => (/^[.']/.test(l) ? `\\&${esc(l)}` : esc(l))).join('\n');
// The text with its closing line ends dropped, by a walk back from the end: /\n+$/ would retry its run from each
// line end in it, a square of the run's length.
const dropEnds = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
};
const example = (s) => (blank(s) ? '' : `.PP\n.EX\n.nf\n${lines(dropEnds(s))}\n.fi\n.EE`);

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = join([para(inline(body(b))), cite && para(`\\[em] ${esc(cite)}`)]);
  return t === '' ? '' : `.RS\n${t}\n.RE`;
}

function image(b) {
  const src = str(b.src).trim();
  const url = safeImageUrl(src);
  const alt = esc(oneLine(str(b.alt)));
  return para(url === null || url === '' ? alt : href(url, alt));
}

// A tbl table, tab between cells: a bold head row, then the rows. A cell tbl would read as a rule
// or a span (_, =, ^, T{) or roff as a request (. or ') gets \& first.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cell = (x) => oneLine(inline(cellContent(x ?? ''))).replace(/^(?=[_=^.']|T\{)/, '\\&');
  const row = (r) => Array.from({ length: n }, (_, j) => cell(r[j])).join('\t');
  const format = (f) => Array(n).fill(f).join(' ');
  return join(['.PP', '.TS', head.length ? format('lb') : '', `${format('l')}.`, head.length ? row(head) : '', ...cells.map(row), '.TE']);
}

function footnote(b) {
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']).filter(([, t]) => t !== '');
  return join(notes.map(([i, t]) => `.IP ${arg(`[${i}]`)} 4\n${text(esc(t))}`));
}

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in bold.
const fallback = (b) => heldText(b, (t) => paras(esc(t)), (tex) => font('B', esc(tex)));

const HANDLERS = {
  heading: (b) => heading(b),
  h1: (b) => heading(b, 1),
  h2: (b) => heading(b, 2),
  h3: (b) => heading(b, 3),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => example(codeSource(b)),
  // Each code tab its label in bold over its lines as written; a diff its file and language over its lines.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && para(font('B', oneLine(esc(str(t.label))))), example(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }))]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), example(str(b.diff))]),
  terminal: (b, c) => join([nonblank(b.title) && para(font('B', oneLine(esc(str(b.title))))), blocks(asList(fieldOf(b, 'children')), c), paras(esc(str(b.footer)))]),
  equation: (b) => example(str(b.tex).trim()),
  expandable: (b, c) => join([nonblank(b.summary) && para(font('B', oneLine(esc(str(b.summary))))), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && para(font('B', oneLine(esc(str(t.label))))), blocks(asList(t.blocks), c)]))),
  image,
  figure: (b, c) => join([isMap(b.child) ? blocks([b.child], c) : '', para(font('I', oneLine(esc(str(b.caption)))))]),
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return `.PP\n${esc(TOO_DEEP)}`;
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/** Blocks one level below the context's. */
function blocks(list, c) {
  const inner = { depth: c.depth + 1 };
  return join(asList(list).map((b) => block(b, inner)));
}

/**
 * The document as a man page: .TH with the name (else the title, else the first h1) upper-cased,
 * the section (1 unless given), meta.date and meta.version; then NAME, the first h1 (else the
 * title) with the first paragraph before any other heading as its one-line description; then the
 * other blocks. A page holding a table opens with '\" t, so man runs it through tbl.
 */
export function toMan(doc, { name, section = '1' } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) ? nonblank(doc.title) : '';
  const h1 = all.findIndex(isH1);
  const next = all.findIndex((b, i) => i !== h1 && isHeading(b));
  const desc = all.findIndex((b, i) => (next === -1 || i < next) && isMap(b) && b.type === 'paragraph');
  const line = (i, read = inline) => {
    try {
      return i === -1 ? '' : oneLine(read(body(all[i])));
    } catch {
      return '';
    }
  };
  const named = line(h1) || esc(oneLine(title));
  const said = named === '' ? '' : line(desc);
  const top = str(name).trim() || title || line(h1, inlineText) || 'untitled';
  const th = `.TH ${[top.toUpperCase(), str(section), str(meta.date), str(meta.version)].map((s) => arg(esc(oneLine(s)))).join(' ')}`;
  const rest = all.filter((_, i) => named === '' || (i !== h1 && i !== desc)).map((b) => block(b, { depth: 0 }));
  const out = join([th, named && `.SH NAME\n${text(said ? `${named} \\- ${said}` : named)}`, ...rest]);
  return `${/^\.TS$/m.test(out) ? "'\\\" t\n" : ''}${out}\n`;
}
