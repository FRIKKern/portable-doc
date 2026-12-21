// SPDX-License-Identifier: Apache-2.0
// toTypst: a PortableDoc document as Typst markup, for papers and reports. #set document and #set
// text from the doc's title and meta; = to ====== headings with an <id> label; *strong*, _emph_,
// #super[…], #sub[…], `raw` and #link; - and + lists with ☐ and ☒ boxes; #table with a table.header; ``` raw blocks;
// $ … $ maths from the TeX; #figure(image(…)) for a file beside the doc; #footnote at each [n]
// marker; callouts and cards as a stroked #block; a field-image as its label and image. Each field is read as the plain-text
// writer reads it, as toJira does, so the word test holds this writer to the same words. Text Typst
// would read as markup gets a backslash (\ # * _ ` $ @ < [ ] ~ ", a // or /* (a / before a mark's * too), -- -? and a - before
// a digit, ..., a ( or . that opens a run, and a line opening with = - + / or 1.); a string escapes
// \ and ". Nothing is fetched or read: an image is a path Typst reads from the doc's own folder.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { toneLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MACROS } from './tex-text.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, maxOf, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// A ( or . that opens a run is escaped too, so no word after a #call( ) or #call[ ] continues it.
const MARKUP = /[\\#*_`$@<[\]~"]|\/(?=[/*])|-(?=[-?\d])|\.(?=\.\.)|^[(.]/g;
// A control character, which no page shows, is a space.
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g;
const esc = (s) => str(s).replace(/\r\n?/g, '\n').replace(MARKUP, '\\$&').replace(CONTROL, ' ');
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
/** A Typst string: its \ and " escaped, on one line. */
const string = (s) => `"${oneLine(str(s)).replace(/[\\"]/g, '\\$&').replace(CONTROL, '')}"`;
const atStart = (l) => l.replace(/^[=+/-]|^(\d+)\.(?=\s|$)/, (m, n) => (n === undefined ? `\\${m}` : `${n}\\.`));
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline markup as paragraphs: a blank line parts them, a line break is a \ at a line's end.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map((p) => p.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join(' \\\n')));
// Inline markup on one line, as a heading, an item, a cell or a content block holds it.
const line = (s) => atStart(oneLine(s));
// Whether s ends with ch and no backslash escapes it.
function bareEnd(s, ch) {
  if (!s.endsWith(ch)) return false;
  let k = s.length - 2;
  while (k >= 0 && s[k] === '\\') k--;
  return (s.length - 2 - k) % 2 === 0;
}
// s with a last / escaped when what comes next is a * or / (it would open a comment), and a last -
// escaped when what comes next is a -, a ? or a digit (Typst would read -- as a dash, -? as a soft
// hyphen, -1 as a minus sign): pieces written apart, as a run's words and the next run's, join here.
const beforeMark = (s, next) => {
  if (/^[*/]/.test(next) && bareEnd(s, '/')) return `${s.slice(0, -1)}\\/`;
  if (/^[-?\d]/.test(next) && bareEnd(s, '-')) return `${s.slice(0, -1)}\\-`;
  return s;
};
// A text effect: its marks hug the words, the spaces around them stay outside.
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${beforeMark(atStart(core.replace(/\n\s*\n/g, '\n')), close)}${close}${s.slice(lead + core.length)}`;
}

/* ── maths ── */

const SYMBOLS = { ...MACROS, '\\le': '≤', '\\ge': '≥', '\\ne': '≠', '\\ldots': '…', '\\cdots': '⋯' };
const OPS = new Set(['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'lim', 'max', 'min']);
const CMD = /\\[A-Za-z]+/y;
const NO = Symbol('not mapped');
/**
 * TeX's common commands as Typst maths: Greek letters and relations as their characters (tex-text.js's
 * table), \frac and \sqrt as frac(a, b) and sqrt(x), ^ and _ with a group as ^(…), letters spaced so
 * none reads as a name. null for TeX past that, which the writer gives as a string in quotes.
 */
export function typstMath(tex) {
  if (tex.length > 2000) return null;
  let i = 0;
  const fail = () => { throw NO; };
  // An argument or a ^( ) group: its parentheses balanced, and no , or ; outside them to end it early.
  const arg = (s, commas = false) => {
    let open = 0;
    for (const ch of s) {
      open += ch === '(' ? 1 : ch === ')' ? -1 : 0;
      if (open < 0 || (open === 0 && !commas && (ch === ',' || ch === ';'))) fail();
    }
    return s === '' || open !== 0 ? fail() : s;
  };
  function command(depth) {
    CMD.lastIndex = i;
    const name = CMD.exec(tex)?.[0] ?? fail();
    i += name.length;
    if (name === '\\frac') return `frac(${arg(atom(depth))}, ${arg(atom(depth))})`;
    if (name === '\\sqrt') return `sqrt(${arg(atom(depth))})`;
    if (Object.hasOwn(SYMBOLS, name)) return SYMBOLS[name];
    return OPS.has(name.slice(1)) ? name.slice(1) : fail();
  }
  function atom(depth) {
    while (/\s/.test(tex[i] ?? '')) i++;
    const ch = tex[i] ?? fail();
    if (ch === '{') return (i++, seq(depth + 1, '}'));
    if (ch === '\\') return command(depth + 1);
    return /[A-Za-z0-9]/.test(ch) ? (i++, ch) : fail();
  }
  function seq(depth, close) {
    if (depth > 20) fail();
    let out = '';
    // A space after a ^ or _ group, or where the TeX has one.
    let spaced = false;
    const push = (t) => {
      const a = out.slice(-2);
      const gap = spaced || (/[\p{L}\p{N}]$/u.test(a) && /^[\p{L}\p{N}]/u.test(t) && !(/\d$/.test(a) && /^\d/.test(t))) || (a.endsWith(')') && /^[\p{L}\p{N}(]/u.test(t));
      out += (gap && out !== '' ? ' ' : '') + t;
      spaced = false;
    };
    while (i < tex.length) {
      const ch = tex[i];
      if (/\s/.test(ch)) (i++, (spaced = true));
      else if (ch === close) return (i++, out);
      else if (ch === '^' || ch === '_') {
        i++;
        if (out === '') fail();
        const a = atom(depth);
        out += ch + ([...a].length === 1 ? a : `(${arg(a, true)})`);
        spaced = true;
      } else if (ch === '{') (i++, push(seq(depth + 1, '}')));
      else if (ch === '\\') push(command(depth));
      else if (ch === '/') (i++, push('slash'));
      else if (/[A-Za-z0-9.+\-=<>(),'!|:;*]/.test(ch)) (i++, push(ch));
      else fail();
    }
    return close ? fail() : out;
  }
  try {
    return seq(0, '') || null;
  } catch (e) {
    if (e === NO) return null;
    throw e;
  }
}
const mathOf = (tex) => typstMath(tex) ?? string(tex);

/* ── inline ── */

const WORDY = /[\p{L}\p{N}]$/u;
// Whether s ends with a * or _ of ours: one no backslash escapes.
function markEnd(s) {
  if (!/[*_]/.test(s.at(-1) ?? '')) return false;
  let k = s.length - 2;
  while (k >= 0 && s[k] === '\\') k--;
  return (s.length - 2 - k) % 2 === 0;
}
// Inline pieces joined. A * or _ between two letters is no markup to Typst, nor are two raw spans
// side by side, so #"" (an empty string) parts them.
// Each piece is looked at only beside the one before it, and joined once at the end, so many pieces join in linear time.
function runs(parts) {
  const out = [];
  for (const p of parts) {
    if (p === '') continue;
    const last = out.at(-1) ?? '';
    const glue = (/^[*_]/.test(p) && WORDY.test(last)) || (markEnd(last) && /^[\p{L}\p{N}]/u.test(p)) || (p[0] === '`' && last.endsWith('`'));
    if (glue) out.push(`#""${p}`);
    else {
      if (out.length) out[out.length - 1] = beforeMark(last, p);
      out.push(p);
    }
  }
  return out.join('');
}

// Plain words, each [n] that names a note of the doc's footnote block as that note: #footnote[…]
// with the label <fn-n> at its first marker, #footnote(<fn-n>) at a later one.
function words(s, c) {
  if (!c.notes) return esc(s);
  return s.split(/(\[\d+\])/).map((part, i) => {
    const n = Number(part.slice(1, -1));
    const text = i % 2 ? c.notes[n - 1] : undefined;
    if (!text) return esc(part);
    if (c.placed.has(n)) return `#footnote(<fn-${n}>)`;
    c.placed.add(n);
    return `#footnote[${line(esc(text))}]<fn-${n}>`;
  }).join('');
}

// A web or mail address is #link("url")[words]; a section of this doc #link(<id>)[words] when one
// heading has that id (Typst stops on a label it cannot find), else its words. As a text effect's
// marks do, the link hugs its words: a space at their edge stays outside, so a, a link to " b" and c
// reads back as a b c, not abc.
function link(url, label, c) {
  if (url === null) return label;
  const core = label.trim();
  const lead = label.length - label.trimStart().length;
  const around = (s) => (core === '' ? s : `${label.slice(0, lead)}${s}${label.slice(lead + core.length)}`);
  if (url.startsWith('#')) return c.labels.has(url.slice(1)) ? around(`#link(<${url.slice(1)}>)[${line(core)}]`) : label;
  return core === '' ? `#link(${string(url)})` : around(`#link(${string(url)})[${line(core)}]`);
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['*', '*'], em: ['_', '_'], s: ['#strike[', ']'], u: ['#underline[', ']'], sup: ['#super[', ']'], sub: ['#sub[', ']'] };
// Inline code on one line in backticks, or #raw("…") when it holds one; code of only spaces is a space.
// Only ASCII white space and line ends fold: \s takes a no-break space too, which made one inside the code
// a plain space.
function mono(v) {
  const s = str(v).replace(/[ \t\n\r\f\v\u2028\u2029]+/g, ' ');
  const core = s.trim();
  if (core === '') return s === '' ? '' : ' ';
  return s.replace(core, () => (core.includes('`') ? `#raw(${string(core)})` : `\`${core}\``));
}

// A * or _ only toggles in Typst: *a *b* c* reads back as a strong "a ", the words b and a strong " c". So a
// run under a strong or an em open around it, or marked one twice (strong and bold), is written in it once.
const BIT = { strong: 1, em: 2 };

function leaf(n, c, linked, inside = 0) {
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
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? mono(text) : words(text, c);
  let seen = inside;
  for (const w of wraps) {
    const bit = BIT[w] ?? 0;
    if (seen & bit) continue;
    seen |= bit;
    out = effect(MARKS[w][0], out, MARKS[w][1]);
  }
  return url === undefined ? out : link(url, out, c);
}

/** Inline content as Typst markup, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false, inside = 0) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(str(nodes), c);
  if (Array.isArray(nodes)) return runs(unwrap(nodes).map((n) => inline(n, c, depth + 1, linked, inside)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked, bits = inside) => inline(asList(n.children), c, depth + 1, inLink, bits);
  const toggle = (open, bit) => (inside & bit ? kids(linked, inside) : effect(open, kids(linked, inside | bit)));
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked, inside);
    case 'strong': case 'bold': return toggle('*', BIT.strong);
    case 'em': case 'italic': return toggle('_', BIT.em);
    case 'strike': case 's': case 'strikethrough': return effect('#strike[', kids(), ']');
    case 'underline': return effect('#underline[', kids(), ']');
    case 'sup': case 'superscript': return effect('#super[', kids(), ']');
    case 'sub': case 'subscript': return effect('#sub[', kids(), ']');
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(safeUrl(str(n.href)), kids(true), c);
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked, inside) : esc(objectText(n));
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
// A heading id Typst takes as a label; fn-n is a footnote's.
const isLabel = (id) => /^[\p{ID_Continue}_:.-]+$/u.test(id) && !/^fn-\d+$/.test(id);

function heading(b, c) {
  const t = line(inline(body(b), c));
  const id = str(b.id);
  return t === '' ? '' : `${'='.repeat(levelOf(b))} ${t}${isLabel(id) ? ` <${id}>` : ''}`;
}

// - or + an item, its nested lists two spaces in; a start other than 1 numbers the first item. An
// item's other blocks follow it two spaces in, after a blank line, so Typst keeps them in the item.
function list(b, c, ordered = b.ordered === true) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 && b.start !== 1 ? b.start : null;
  const out = [];
  asList(b.items).forEach((it, i) => {
    const mark = !ordered ? '-' : i === 0 && start !== null ? `${start}.` : '+';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    out.push(`${c.indent}${mark} ${box}${line(inline(itemContent(it), c))}`.trimEnd());
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, indent: nested ? `${c.indent}  ` : '' });
      if (s === '') continue;
      out.push(nested && s.startsWith(`${c.indent}  `) ? s : `\n${s.split('\n').map((l) => (l === '' ? l : `${c.indent}  ${l}`)).join('\n')}`);
    }
  });
  return out.join('\n');
}

// A #block with a stroke: the tone's label and the title in bold, the content, then every block of its body.
function callout(b, c) {
  const title = nonblank(b.title);
  const head = `*${toneLabel(b.tone)}:*${title && ` ${line(esc(title))}`}`;
  const inner = join([head, lines(inline(body(b), c)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `#block(stroke: 0.5pt, inset: 8pt, radius: 4pt, width: 100%)[\n${inner}\n]`;
}

// The source as written in a raw block, its fence longer than any run of backticks in it.
function code(source, lang) {
  const text = str(source).replace(/\r\n?/g, '\n');
  // Its line ends at the end dropped, walked back by hand: /\n+$/ would try every run of them inside the code.
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end--;
  const src = text.slice(0, end);
  if (src.trim() === '') return '';
  const fence = '`'.repeat(maxOf((src.match(/`+/g) ?? []).map((r) => r.length + 1), 3));
  const l = str(lang).trim().toLowerCase();
  return `${fence}${/^[a-z][\w-]*$/.test(l) ? l : ''}\n${src}\n${fence}`;
}

function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? `$ ${mathOf(tex)} $` : `$${mathOf(tex)}$`;
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = lines(inline(body(b), c));
  if (t === '' && !cite) return '';
  return `#quote(block: true${cite && `, attribution: [${line(esc(cite))}]`})[\n${t}\n]`;
}

// A path in the doc's folder, which Typst reads: no scheme, not from / \ or ~, no .. step.
const inFolder = (u) => !/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[/\\~]/.test(u) && !/(^|[/\\])\.\.([/\\]|$)/.test(u);
// image("path", alt:), in a #figure with its caption; another address a link of the alt. An unsafe address is its words only.
function image(b, c, caption = '') {
  const src = nonblank(b.src);
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  if (!inFolder(url)) return join([link(url, esc(alt), c), cap && effect('_', esc(cap))]);
  const pic = `image(${string(url)}${alt && `, alt: ${string(alt)}`})`;
  return cap ? `#figure(${pic}, caption: [${line(esc(cap))}])` : `#${pic}`;
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, c, str(b.caption));
  const cap = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', cap && effect('_', cap)]);
}

// A field-image as its label and its image; a {"url": …} value read as plain text reads it. No safe address: its plain text.
function fieldImage(b, c) {
  let src = str(b.value).trim();
  if (src.startsWith('{')) {
    try {
      src = str(JSON.parse(src).url).trim() || src;
    } catch {
      /* the string itself */
    }
  }
  if (safeImageUrl(src) === null) return fallback(b);
  const label = oneLine(str(b.label));
  return join([label && `${line(esc(label))}:`, image({ src, alt: label }, c)], ' ');
}

// A card as a stroked #block: its media as images, its title a bold line, then its body and action.
function card(b, c) {
  const slot = (name) => (isMap(b.slots) ? asList(b.slots[name]) : []);
  const media = slot('media').map((el) => (isMap(el) && !('type' in el) ? { ...el, type: 'image' } : el));
  const title = slot('title').map((el) => (isHeading(el) ? effect('*', line(inline(body(el), c, 0, false, BIT.strong))) : blocks([el], c)));
  const inner = join([blocks(media, c), ...title, blocks([...slot('body'), ...slot('action')], c)]);
  return inner === '' ? '' : `#block(stroke: 0.5pt, inset: 8pt, radius: 4pt, width: 100%)[\n${inner}\n]`;
}

// #table(columns: n, table.header([…]), [cell], …), one row a line.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => Array.from({ length: n }, (_, j) => `[${line(inline(cellContent(r[j] ?? ''), c))}]`).join(', ');
  return ['#table(', `  columns: ${n},`, ...(head.length ? [`  table.header(${row(head)}),`] : []), ...cells.map((r) => `  ${row(r)},`), ')'].join('\n');
}

// The notes no marker placed, numbered n. as the doc numbers them; another footnote block's all.
function footnote(b, c) {
  const mine = c.notesBlock === b;
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']);
  return notes.filter(([n, t]) => t !== '' && !(mine && c.placed.has(n))).map(([n, t]) => `${n}. ${line(esc(t))}`).join('\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as maths.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), (tex) => `$${mathOf(tex)}$`);
const bold = (s) => (nonblank(s) ? effect('*', esc(oneLine(str(s)))) : '');

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => lines(inline(body(b), c)),
  ingress: (b, c) => lines(inline(body(b), c)),
  eyebrow: (b, c) => lines(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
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
  image: (b, c) => image(b, c),
  figure,
  table,
  footnote,
  divider: () => '#line(length: 100%)',
  'field-image': fieldImage,
  card,
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    // A nested list keeps the spaces its first line opens with.
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, indent: '' })));

// The heading ids a link may name: each held by one heading this writer writes as one.
function labelsOf(all) {
  const count = new Map();
  const stack = [all];
  while (stack.length) {
    const x = stack.pop();
    if (!x || typeof x !== 'object') continue;
    if (!Array.isArray(x) && typeof x.type === 'string' && !Object.hasOwn(HANDLERS, x.type)) continue;
    // A card's title is a bold line, no heading a link can name.
    if (x.type === 'card' && isMap(x.slots)) {
      stack.push(x.slots.media, x.slots.body, x.slots.action);
      continue;
    }
    if (isHeading(x) && isLabel(str(x.id))) count.set(x.id, (count.get(x.id) ?? 0) + 1);
    for (const v of Object.values(x)) stack.push(v);
  }
  return new Set([...count].filter(([, n]) => n === 1).map(([id]) => id));
}

const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));

/**
 * The document as Typst markup: #set document with its title and author, #set text with its
 * language, the title shown big unless the first block is a heading saying it, then the blocks.
 */
export function toTypst(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const said = isHeading(all.find(isMap)) && oneLine(inlineText(body(all.find(isMap)))) === title;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((n) => (isMap(n) ? oneLine(str(n.text)) : '')) : null;
  const c = { depth: 0, indent: '', notes, notesBlock, placed: new Set(), labels: labelsOf(all) };
  const author = metaText(meta.author);
  const [lang, ...rest] = metaText(meta.lang).toLowerCase().split(/[-_]/);
  const region = rest.find((p) => /^[a-z]{2}$/.test(p));
  const settings = [
    title || author ? `#set document(${join([title && `title: ${string(title)}`, author && `author: ${string(author)}`], ', ')})` : '',
    /^[a-z]{2,3}$/.test(lang) ? `#set text(lang: "${lang}"${region ? `, region: "${region}"` : ''})` : '',
  ];
  const out = join([join(settings, '\n'), title && !said ? `#align(center)[#text(size: 1.6em)[*${line(esc(title))}*]]` : '', ...all.map((b) => block(b, c))]);
  return out === '' ? '' : `${out}\n`;
}
