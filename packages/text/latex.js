// SPDX-License-Identifier: Apache-2.0
// toLatex: a PortableDoc document as a LaTeX article, or with { body: true } its body alone.
// Headings, paragraphs, lists, tables, code, equations, quotes, callouts, images, figures,
// footnotes, steps, tabs, columns, cards, expandables, file trees, stats and charts have a LaTeX
// form (README's table lists each); any other block is its plain text (toPlainText), escaped, with
// an equation inside it kept as math. Each field is read as the plain-text writer reads it, so the
// word test (writers-keep-words.test.mjs) holds this writer to the same words.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, bodyOf, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { toPlainText } from './index.js';
import { unsafeMath } from './latex-math.js';
import { barChart, chart, stat, stats } from './latex-data.js';
import { cellContent, tableParts } from './confluence.js';
import { parseCitation } from './citations.js';

const SPECIAL = { '\\': '\\textbackslash{}', '#': '\\#', $: '\\$', '%': '\\%', '&': '\\&', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
// Pairs T1 fonts set as one glyph: -- and --- dashes, `` and '' quotes, << >> guillemets, ,, a low
// quote, !` and ?` inverted marks. An empty group between the two keeps each character as written.
const LIGATURE = /-(?=-)|`(?=`)|'(?=')|<(?=<)|>(?=>)|,(?=,)|[!?](?=`)/g;
const PAIR = /^(?:--|``|''|<<|>>|,,|[!?]`)$/;
/** Text with every LaTeX special character escaped and no two characters set as one. */
const esc = (s) => str(s).replace(/[\\#$%&_{}~^]/g, (c) => SPECIAL[c]).replace(LIGATURE, '$&{}');
/** Written runs side by side, an empty group where one ends and the next starts a ligature pair; an empty run parts nothing. */
const seam = (parts) => parts.filter((p) => p !== '').map((p, i, kept) => (i && PAIR.test(kept[i - 1].slice(-1) + p[0]) ? `{}${p}` : p)).join('');
// An address inside \href or \includegraphics: what would break the argument is percent-encoded.
const addr = (u) => u.replace(/[\\{}^\s]/g, (c) => encodeURIComponent(c)).replace(/[#%&]/g, (c) => `\\${c}`);
// TeX ends a line at CR as well as LF, so both fold (an image's alt sits after a % comment): each
// run of space that holds a line end is one space. The run is found whole, once, so a long run of
// spaces with no line end in it costs its length, not its length squared.
const LINE_END = /[\n\r\f\v\u0085\u2028\u2029]/;
const oneLine = (s) => s.replace(/[\s\u0085]+/g, (run) => (LINE_END.test(run) ? ' ' : run)).trim();
// Lines of a paragraph as LaTeX: a blank line parts paragraphs, a single break is \newline.
const lines = (s) => s.split(/\n[ \t]*\n\s*/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join('\\newline\n')).filter(Boolean).join('\n\n');
const parasOf = (parts) => parts.filter((p) => p !== '').join('\n\n');
const paras = (...parts) => parasOf(parts);
// Text after \item or a row's \\ that opens with [ would be read as an option.
const guard = (s) => (s.startsWith('[') ? `{}${s}` : s);
const env = (name, inner, arg = '') => `\\begin{${name}}${arg}\n${inner}\n\\end{${name}}`;
const bold = (s) => (s === '' ? '' : `\\textbf{${s}}`);
// A string field as the plain-text writer reads it (its text, on one line), escaped.
const one = (raw, c) => oneLine(words(str(raw), c));
// A tab's label as a run-in heading.
const runIn = (raw, c) => {
  const t = one(raw, c);
  return t === '' ? '' : `\\paragraph{${t}}`;
};

// The languages listings knows, as it spells them.
const LISTINGS = {
  awk: 'Awk', bash: 'bash', c: 'C', 'c++': 'C++', cpp: 'C++', csh: 'csh', delphi: 'Delphi', erlang: 'erlang', fortran: 'Fortran', go: 'Go', haskell: 'Haskell', html: 'HTML',
  java: 'Java', ksh: 'ksh', latex: 'TeX', lisp: 'Lisp', lua: 'Lua', make: 'make', makefile: 'make', matlab: 'Matlab', ocaml: 'Caml', octave: 'Octave', pascal: 'Pascal', perl: 'Perl',
  php: 'PHP', prolog: 'Prolog', py: 'Python', python: 'Python', r: 'R', rb: 'Ruby', ruby: 'Ruby', scala: 'Scala', sh: 'sh', shell: 'bash', sql: 'SQL', tcl: 'tcl', tex: 'TeX',
  verilog: 'Verilog', vhdl: 'VHDL', xml: 'XML',
};

/* ── inline: the plain-text writer's leaves (inline.js flatten), each in its LaTeX form ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// A blank line inside a mark's braces would part the paragraph there and leave each half's brace
// unclosed: inside a mark it is one line break, as toTypst's effect keeps it.
const PARA_BREAK = /\n[ \t]*\n\s*/g;
const inMark = (s) => s.replace(PARA_BREAK, '\n');
const wrap = (cmd, s) => (s.trim() === '' ? s : `${cmd}{${inMark(s)}}`);

function href(url, label) {
  if (url === null) return label;
  if (url.startsWith('#')) return label;
  return `\\href{${addr(url)}}{${label.trim() === '' ? esc(url) : inMark(label)}}`;
}

// Plain words, each [n] that names a note of the doc's footnote block written as that note,
// numbered n as the doc numbers it: \footnote[n] at its first marker, \footnotemark[n] at a later
// one. In a heading (a moving argument) or a table cell (where \footnote is lost) the first is a
// \footnotemark[n] too, its note a \footnotetext[n] the block writes after itself (c.after).
function words(s, c) {
  if (!c.notes) return esc(s);
  return s.split(/(\[\d+\])/).map((part, i) => {
    const n = Number(part.slice(1, -1));
    const text = i % 2 ? c.notes[n - 1] : undefined;
    if (!text) return esc(part);
    if (c.placed.has(n)) return `\\protect\\footnotemark[${n}]`;
    c.placed.add(n);
    if (!c.after) return `\\protect\\footnote[${n}]{${oneLine(esc(text))}}`;
    c.after.push(`\\footnotetext[${n}]{${oneLine(esc(text))}}`);
    return `\\protect\\footnotemark[${n}]`;
  }).join('');
}
// A block whose notes cannot sit at their markers, with each as a \footnotetext after it.
const notesAfter = (form) => (b, c) => {
  const after = [];
  const out = form(b, { ...c, after });
  return out === '' || !after.length ? out : `${out}\n${after.join('\n')}`;
};

function leaf(n, c, linked) {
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
      case 'bold': case 'strong': wraps.push('\\textbf'); break;
      case 'italic': case 'em': wraps.push('\\emph'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('\\sout'); break;
      case 'underline': wraps.push('\\uline'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? wrap('\\texttt', esc(text)) : words(text, c);
  // Blank words take no wrap; else every wrap at once, the first innermost, so a leaf with many
  // marks is checked for blankness once and built in one join, not trimmed and copied per mark.
  if (wraps.length && out.trim() !== '') out = `${wraps.map((w) => `${w}{`).reverse().join('')}${inMark(out)}${'}'.repeat(wraps.length)}`;
  return url === undefined ? out : href(url, out);
}

// A bibliography key \cite takes as written.
const BIB_KEY = /^[A-Za-z0-9_:.+/-]+$/;
// With the bibliography option, a citation of keys it holds as \cite{key}, a locator as \cite[p. 4]{key}; else null.
function cites(value, c) {
  const items = c.bib ? parseCitation(value) : null;
  if (!items || !items.every((it) => c.bib.keys.has(it.key) && BIB_KEY.test(it.key))) return null;
  return items.map((it) => `${esc(it.prefix)}\\cite${it.suffix.trim() ? `[${esc(it.suffix.replace(/^\s*,?\s*/, '').trim())}]` : ''}{${it.key}}`).join('; ');
}

/** Inline content as LaTeX, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return words(str(nodes), c);
  if (Array.isArray(nodes)) return seam(unwrap(nodes).map((n) => inline(n, c, depth + 1, linked)));
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return wrap('\\textbf', kids());
    case 'em': case 'italic': return wrap('\\emph', kids());
    case 'strike': case 's': case 'strikethrough': return wrap('\\sout', kids());
    case 'underline': return wrap('\\uline', kids());
    case 'code': return cites(codeValue(n), c) ?? wrap('\\texttt', esc(codeValue(n)));
    case 'link': return linked ? kids() : href(safeUrl(str(n.href)), kids(true));
    case 'wikilink': return words((str(n.alias) || inlineText(n.children) || str(n.target)).trim(), c);
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return words([str(n.text), str(n.note)].filter(Boolean).join(' — '), c);
    case 'valueref': return words(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), c);
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : words(objectText(n), c);
    }
  }
}

/* ── blocks ── */

const SECTION = ['section', 'subsection', 'subsubsection', 'paragraph', 'paragraph', 'paragraph'];
const COUNTERS = ['enumi', 'enumii', 'enumiii', 'enumiv'];

function heading(b, c, fixed) {
  const t = oneLine(inline(body(b), c));
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return t === '' ? '' : `\\${SECTION[Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n - 1 : 1]}{${t}}`;
}

// A list item stored as a JSON-encoded inline array decodes to that array.
function itemContent(item) {
  if (typeof item === 'string' && item.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(item.trim());
      if (Array.isArray(parsed) && parsed.length && isMap(parsed[0])) return parsed;
    } catch {
      /* plain text */
    }
  }
  return isMap(item) ? bodyOf(item, 'list.items[]') : item;
}
const listChildren = (item) => (isMap(item) ? asList(item.children).filter((k) => isMap(k) && typeof k.type === 'string' && (Array.isArray(k.items) || !LIST_TYPES.includes(k.type))) : []);

function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const task = b.task === true;
  const numbered = ordered && !task;
  const inner = numbered ? { ...c, enums: c.enums + 1 } : c;
  const start = numbered && Number.isInteger(b.start) && b.start !== 1 && c.enums < 4 ? `\\setcounter{${COUNTERS[c.enums]}}{${b.start - 1}}\n` : '';
  // Past enumerate's four counters each item carries its number, so a start there is kept too.
  const first = Number.isInteger(b.start) ? b.start : 1;
  const out = items.map((item, i) => {
    const box = task ? (isMap(item) && item.checked === true ? '[$\\boxtimes$]' : '[$\\square$]') : numbered && c.enums >= 4 ? `[${first + i}.]` : '';
    return paras(`\\item${box} ${guard(lines(inline(itemContent(item), inner)))}`.trimEnd(), blocks(listChildren(item), inner));
  });
  return env(numbered ? 'enumerate' : 'itemize', start + out.join('\n'));
}

function callout(b, c) {
  const label = `\\textbf{${oneLine(words(calloutLabel(b), c))}:}`;
  return env('framed', paras(`${label} ${lines(inline(body(b), c))}`.trimEnd(), blocks(isMap(b.slots) ? asList(b.slots.body) : [], { ...c, boxed: true })));
}

// The source without its trailing line feeds, as /\n+$/ drops them, walked back by hand: that regex
// retries from each line feed of a long run inside the source, a cost of the run's length squared.
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}
// Only a source holding both environments' ends is kept from ending one early, by a space.
const verbatim = (source, name) => dropTrailingBreaks(source).replaceAll(`\\end{${name}}`, `\\end {${name}}`);

function code(b) {
  const source = codeSource(b);
  if (source.trim() === '') return '';
  const key = str(fieldOf(b, 'lang')).trim().toLowerCase();
  // Only a name LISTINGS holds itself, so a lang of constructor or __proto__ names no language.
  const lang = Object.hasOwn(LISTINGS, key) ? LISTINGS[key] : undefined;
  // listings reads bytes, so a source past ASCII names no language.
  const named = lang && /^[\x09\x0a\x0d\x20-\x7e]*$/.test(source);
  const ends = (name) => source.includes(`\\end{${name}}`);
  // Each form ends at its own \end, so a source holding one is written in the other, as written.
  if (!ends('lstlisting') && (named || ends('verbatim'))) return env('lstlisting', verbatim(source, 'lstlisting'), named ? `[language=${lang}]` : '');
  return env('verbatim', verbatim(source, 'verbatim'));
}

/** A code tab as the code block it shows. */
const tabCode = (t) => ({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value'), lang: str(t.language) });
const codeTabs = (b, c) => parasOf(asList(b.tabs).filter(isMap).map((t) => paras(runIn(t.label, c), code(tabCode(t)))));
// A diff's file and language over its lines, as written.
const diff = (b, c) => paras(lines(words([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '), c)), code({ type: 'code', value: str(b.diff) }));

// pdflatex runs every command in the .tex, so an equation is written as math only when
// latex-math.js finds nothing in it but math commands; else as escaped text with a notice.
/** An equation's TeX as math, inline or display, or as escaped text with a notice when it is unsafe to build. */
function math(tex, display, displayed) {
  const why = unsafeMath(tex);
  if (why) return `\\texttt{${oneLine(esc(tex))}} (equation not written as math: ${esc(why)})`;
  return display === true ? displayed(tex) : `$${tex}$`;
}

function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return math(tex, b.display, (t) => env('equation*', t));
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = paras(lines(inline(body(b), c)), cite && `--- ${words(cite, c)}`);
  return t === '' ? '' : env('quote', t);
}

/** Whether `url` is a relative path that stays in the folder of the .tex: pdflatex reads it as a file. */
const insideFolder = (url) => !/^[/\\~|"]/.test(url) && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !/(^|[/\\])\.\.([/\\]|$)/.test(url) && !/[\\\x00-\x1f]/.test(url);

function image(b, c) {
  const src = str(b.src).trim();
  if (src === '') return '';
  // A file path with no scheme is what LaTeX includes; a scheme only as a link would allow it.
  const url = safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  // pdflatex reads the file: only a path inside the doc's folder, never /etc/…, ~/…, ../… or a |pipe.
  if (url === null) return words(alt, c);
  // pdflatex cannot fetch a web image: it is a link, its alt the words.
  if (/^https?:/i.test(url)) return href(url, words(alt, c));
  if (!insideFolder(url)) return words(alt, c);
  // A width in pixels the image keeps, as px; else the line's width.
  const width = /^\d+(?:\.\d+)?$/.test(str(b.width).trim()) && Number(str(b.width)) > 0 ? `${str(b.width).trim()}px` : '\\linewidth';
  return `${alt ? `% ${alt}\n` : ''}\\includegraphics[width=${width}]{${addr(url)}}`;
}

function figure(b, c) {
  const caption = oneLine(words(str(b.caption), c));
  // A float cannot sit in a minipage or a frame: there the figure is centred where it stands.
  if (c.boxed) {
    const kept = paras(isMap(b.child) ? blocks([b.child], c) : '', caption);
    return kept === '' ? '' : env('center', kept);
  }
  const inner = paras('\\centering', isMap(b.child) ? blocks([b.child], c) : '', caption && `\\caption{${caption}}`);
  return inner === '\\centering' ? '' : env('figure', inner, '[h]');
}

const ALIGN = { left: 'l', center: 'c', right: 'r' };

// Its head and rows as the other text writers read them (tableParts): merged cells, drawn columns
// (delta, spark) and keyed rows past the cell cap keep the plain-text writer's form.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n, types } = parts;
  if (n === 0) return '';
  const align = Array.from({ length: n }, (_, j) => {
    const own = [head[j], ...cells.map((r) => r[j])].map((x) => (isMap(x) && Object.hasOwn(ALIGN, str(x.align)) ? ALIGN[str(x.align)] : undefined)).find(Boolean);
    return own ?? (types[j] === 'num' ? 'r' : 'l');
  });
  const row = (r) => `${guard(Array.from({ length: n }, (_, j) => oneLine(inline(cellContent(r[j] ?? ''), c))).join(' & '))} \\\\`;
  const rule = ['\\toprule', ...(head.length ? [row(head), '\\midrule'] : []), ...cells.map(row), '\\bottomrule'];
  return `\\noindent\n${env('tabular', rule.join('\n'), `{${align.join('')}}`)}`;
}

function footnote(b, c) {
  const mine = c.noteBlock === b;
  const notes = asList(b.notes).map((note, i) => [i + 1, isMap(note) ? str(note.text) : '']).filter(([i, t]) => t !== '' && !(mine && c.placed.has(i)));
  if (!notes.length) return '';
  return env('enumerate', notes.map(([i, t]) => `\\item[${i}.] ${oneLine(esc(t))}`).join('\n'));
}

// Another block: its plain text, escaped, each equation in it kept as math.
const HELD = /\uE010(\d+)\uE011/g;
function hold(x, math, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH || !x || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((y) => hold(y, math, depth + 1));
  if (x.type === 'equation' && str(x.tex).trim() !== '') return { type: 'paragraph', text: `\uE010${math.push(x) - 1}\uE011` };
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, hold(v, math, depth + 1)]));
}
function fallback(b, c) {
  const found = [];
  const text = toPlainText([hold(b, found)]);
  return lines(words(text, c)).replace(HELD, (held, i) => (!found[i] ? held : math(str(found[i].tex).trim(), found[i].display, (t) => `\\[${t}\\]`)));
}

/* ── layout: each read as blocks-layout.js reads it ── */

function steps(b, c) {
  const kept = asList(b.steps).filter(isMap).map((s) => ({ title: one(s.title, c), blocks: asList(itemOf(s, 'steps.steps[]', 'blocks')) })).filter((s) => s.title !== '' || s.blocks.length);
  if (!kept.length) return '';
  const inner = { ...c, enums: c.enums + 1 };
  const items = kept.map((s, i) => paras(`\\item${c.enums >= 4 ? `[${i + 1}.]` : ''} ${bold(s.title)}`.trimEnd(), blocks(s.blocks, inner)));
  return env('enumerate', items.join('\n'));
}

const tabs = (b, c) => parasOf(asList(b.tabs).filter(isMap).map((t) => paras(runIn(t.label, c), blocks(asList(t.blocks), c))));

// Two or three columns side by side, each a minipage; more, one after another under a rule.
function columns(b, c) {
  const cols = asList(b.columns).map((col) => asList(col));
  const side = cols.filter((col) => col.length).length;
  const parts = cols.map((col) => blocks(col, side >= 2 && side <= 3 ? { ...c, boxed: true } : c)).filter((p) => p !== '');
  if (parts.length < 2 || parts.length > 3) return parts.join('\n\n\\par\\medskip\\hrule\\medskip\n\n');
  const width = parts.length === 2 ? '0.48' : '0.32';
  return `\\noindent\n${parts.map((p) => env('minipage', p, `[t]{${width}\\linewidth}`)).join('\\hfill\n')}`;
}

const framed = (inner) => (inner === '' ? '' : env('framed', inner));
const cards = (b, c) => parasOf(asList(b.items).map((it) => (isMap(it) ? framed(paras(bold(one(it.title, c)), lines(words(str(it.text), c)))) : '')));

const HEADINGS = ['heading', 'h1', 'h2', 'h3'];
function card(b, c) {
  const slot = (name) => (isMap(b.slots) ? asList(b.slots[name]) : []);
  const boxed = { ...c, boxed: true };
  const media = slot('media').map((el) => (isMap(el) && !('type' in el) ? { ...el, type: 'image' } : el));
  // Its title a bold line, not a numbered section.
  const title = slot('title').map((el) => (isMap(el) && HEADINGS.includes(str(el.type)) ? bold(oneLine(inline(body(el), c))) : blocks([el], boxed)));
  return framed(parasOf([blocks(media, boxed), ...title, blocks([...slot('body'), ...slot('action')], boxed)]));
}

// A data block's form (latex-data.js), else, with no data, its plain text.
const data = (form) => (b, c) => form(b, { one: (s) => one(s, c), para: (s) => lines(words(str(s), c)) }) || fallback(b, c);

const HANDLERS = {
  heading: notesAfter((b, c) => heading(b, c)),
  h1: notesAfter((b, c) => heading(b, c, 1)),
  h2: notesAfter((b, c) => heading(b, c, 2)),
  h3: notesAfter((b, c) => heading(b, c, 3)),
  paragraph: (b, c) => lines(inline(body(b), c)),
  ingress: (b, c) => lines(inline(body(b), c)),
  eyebrow: (b, c) => lines(inline(body(b), c)),
  blockquote: quote,
  quote,
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code,
  'code-tabs': codeTabs,
  diff,
  steps,
  tabs,
  columns,
  cards,
  card,
  expandable: (b, c) => paras(bold(one(b.summary, c)), blocks(asList(fieldOf(b, 'blocks')), c)),
  filetree: (b, c) => paras(code({ type: 'code', value: str(b.text) }), lines(words(str(b.legend), c))),
  stat: data(stat),
  stats: data(stats),
  'stat-grid': data(stats),
  chart: data(chart),
  'bar-chart': data(barChart),
  terminal: (b, c) => paras(nonblank(b.title) && `\\textbf{${oneLine(words(str(b.title), c))}}`, blocks(asList(fieldOf(b, 'children')), c), lines(words(str(b.footer), c))),
  equation,
  image,
  figure,
  table: notesAfter(table),
  footnote,
  divider: () => '\\par\\medskip\\hrule\\medskip',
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

/** Blocks one level below the context's. */
function blocks(list, c) {
  const inner = { ...c, depth: c.depth + 1 };
  return parasOf(asList(list).map((b) => block(b, inner)));
}

const PREAMBLE = [
  '\\documentclass{article}',
  '\\usepackage[utf8]{inputenc}',
  '\\usepackage[T1]{fontenc}',
  '\\usepackage{amsmath,amssymb}',
  '\\usepackage{graphicx}',
  '\\usepackage{booktabs}',
  '\\usepackage{listings}',
  '\\usepackage{framed}',
  '\\usepackage[normalem]{ulem}',
  '\\usepackage{hyperref}',
];
// babel's name for a doc's meta.lang, by its first subtag; a language not here gets no babel line.
const BABEL = { da: 'danish', de: 'ngerman', en: 'english', es: 'spanish', fi: 'finnish', fr: 'french', it: 'italian', nb: 'norsk', nl: 'dutch', nn: 'nynorsk', no: 'norsk', pl: 'polish', pt: 'portuguese', sv: 'swedish' };
const babelOf = (doc) => {
  const key = isMap(doc) && isMap(doc.meta) ? str(doc.meta.lang).split('-')[0].toLowerCase() : '';
  return Object.hasOwn(BABEL, key) ? BABEL[key] : '';
};

/**
 * The document as a LaTeX article: a preamble (with babel in the language of meta.lang, when babel
 * names it), the doc's title (when it has one) and its blocks. \maketitle shows the title unless
 * the first block is a heading that says it already, so the title is shown once.
 * With `{ bibliography: { name, keys } }` each [@key] citation whose keys are all in `keys` is \cite{key},
 * and \bibliographystyle{plain} with \bibliography{name} (a name not of letters, digits, _ and -: references) end it.
 * With `{ body: true }`, the blocks alone, to place in a document of your own. Throws a TypeError
 * when `body` is not true or false.
 */
export function toLatex(doc, options) {
  const bodyOnly = isMap(options) ? options.body : undefined;
  if (bodyOnly !== undefined && typeof bodyOnly !== 'boolean') throw new TypeError('toLatex: body must be true or false');
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  // The first footnote block at the top: each [n] in the text is its nth note.
  const noteBlock = all.find((b) => isMap(b) && b.type === 'footnote') ?? null;
  const notes = noteBlock ? asList(noteBlock.notes).map((n) => (isMap(n) ? str(n.text) : '')) : null;
  const given = isMap(options) && isMap(options.bibliography) ? options.bibliography : null;
  const bib = given && { keys: new Set(asList(given.keys instanceof Set ? [...given.keys] : given.keys)), name: /^[A-Za-z0-9_-]+$/.test(str(given.name)) ? str(given.name) : 'references' };
  const c = { depth: 0, enums: 0, notes, noteBlock, placed: new Set(), bib };
  const out = parasOf([...all.map((b) => block(b, c)), bib ? `\\bibliographystyle{plain}\n\\bibliography{${bib.name}}` : '']);
  if (bodyOnly) return out === '' ? '' : `${out}\n`;
  const title = isMap(doc) ? oneLine(esc(doc.title)) : '';
  const top = title ? `\\title{${title}}\n\\date{}\n` : '';
  const said = isMap(all[0]) && /^(heading|h[1-6])$/.test(str(all[0].type)) && toPlainText([all[0]]).trim() === nonblank(doc.title);
  const babel = babelOf(doc);
  const preamble = babel ? [...PREAMBLE.slice(0, 3), `\\usepackage[${babel}]{babel}`, ...PREAMBLE.slice(3)] : PREAMBLE;
  return `${preamble.join('\n')}\n${top}\n\\begin{document}\n${title && !said ? '\\maketitle\n' : ''}${out ? `${out}\n` : ''}\\end{document}\n`;
}
