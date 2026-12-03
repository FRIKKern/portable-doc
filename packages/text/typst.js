// SPDX-License-Identifier: Apache-2.0
// toTypst: a PortableDoc document as Typst markup, for papers and reports. = headings with
// <label>s, *strong* and _emph_, `raw`, #link, - and + lists, #table with a table.header row,
// ``` raw blocks, $ … $ maths from the TeX, #figure, #footnote at its marker and callouts as a
// #block with a stroke. Any other block is its plain text (toPlainText), escaped, with an equation
// inside it kept as maths. Each field is read as toConfluence reads it, so the word test
// (writers-keep-words.test.mjs) holds this writer to the same words. Every piece of the doc's text
// gets a backslash before what Typst reads as markup (# * _ ` $ @ < > [ ] \ ~, a // or /* that
// opens a comment, a - that makes a dash or a minus, and = - + / or 1. at a line's start); a
// string's \ and " are escaped. Nothing is fetched or read: an image is #image only for a file
// inside the doc's folder, a web image a #link.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/* ── escaping ── */

const MARKUP = /[\\#*_`$@<>[\]~]|\/(?=[/*])|-(?=[-?\d])/g;
/** Text as Typst shows it as written: a backslash before each character it would read as markup. */
const esc = (s) => str(s).replace(MARKUP, (m) => `\\${m}`);
// A line, or a content block, opening with a heading, list or term mark, or 1., shows it as written.
const atStart = (l) => l.replace(/^(\s*)([=+\-/]|\d+\.)/, (_, sp, m) => (m.length === 1 ? `${sp}\\${m}` : `${sp}${m.slice(0, -1)}\\.`));
/** A Typst string of `s`: its \ and " escaped, its line ends spaces. */
const quote = (s) => `"${str(s).replace(/[\\"]/g, (ch) => `\\${ch}`).replace(/\r\n?|\n|\t/g, ' ')}"`;
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines kept, each guarded, a blank one dropped.
const para = (s) => s.split('\n').map((l) => atStart(l.trim())).filter(Boolean).join('\n');
// Escaped plain text as paragraphs: a blank line parts them.
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
const bold = (s) => (nonblank(s) ? `*${atStart(esc(oneLine(str(s))))}*` : '');

/* ── maths: the TeX as Typst maths, through a small table; any other TeX an escaped string ── */

const GREEK = 'alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega';
const COMMANDS = {
  ...Object.fromEntries(GREEK.split(' ').map((g) => [g, g])),
  epsilon: 'epsilon.alt', varepsilon: 'epsilon', phi: 'phi.alt', varphi: 'phi', vartheta: 'theta.alt',
  le: '<=', leq: '<=', ge: '>=', geq: '>=', ne: '!=', neq: '!=', approx: 'approx', equiv: 'equiv',
  cdot: 'dot.op', times: 'times', div: 'div', pm: 'plus.minus', mp: 'minus.plus', infty: 'infinity',
  to: '->', rightarrow: '->', leftarrow: '<-', in: 'in', notin: 'in.not', subset: 'subset', forall: 'forall', exists: 'exists',
  partial: 'partial', nabla: 'nabla', sum: 'sum', prod: 'product', int: 'integral', ldots: 'dots.h', dots: 'dots.h', cdots: 'dots.c',
  sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', lim: 'lim', max: 'max', min: 'min',
};
// TeX characters Typst maths reads the same; / is a fraction there, so a slash is written slash.
const CHARS = { '+': '+', '-': '-', '=': '=', '(': '(', ')': ')', '|': '|', '!': '!', ',': ',', '.': '.', '<': '<', '>': '>', '*': '*', '/': 'slash', "'": "'" };
const MATH_TOKEN = /\s+|\\[A-Za-z]+|\\[\s\S]|[A-Za-z]+|\d+(?:\.\d+)?|[\s\S]/g;
const MATH_DEPTH = 32;

// One atom and its scripts, or null for TeX outside the table.
function atom(p) {
  const t = p.toks[p.i++];
  let out;
  if (/^[A-Za-z]+$/.test(t)) out = t.length === 1 ? t : `"${t}"`;
  else if (/^\d/.test(t)) out = t;
  else if (t === '{') out = row(p, true);
  else if (t === '\\frac') {
    const a = arg(p, false);
    const b = a === null ? null : arg(p, false);
    out = b === null ? null : `frac(${a}, ${b})`;
  } else if (t === '\\sqrt') {
    const a = skip(p) === '[' ? null : arg(p, false);
    out = a === null ? null : `sqrt(${a})`;
  } else if (/^\\(?:text|mathrm|textrm|operatorname)$/.test(t)) {
    // Words as upright text: the group's characters as written, with no command or brace in them.
    skip(p);
    if (p.toks[p.i] !== '{') return null;
    let words = '';
    for (p.i++; p.i < p.toks.length && p.toks[p.i] !== '}'; p.i++) words += p.toks[p.i];
    if (p.toks[p.i++] !== '}' || /[\\{"]/.test(words)) return null;
    out = `"${words}"`;
  } else if (t.startsWith('\\')) out = Object.hasOwn(COMMANDS, t.slice(1)) ? COMMANDS[t.slice(1)] : null;
  else out = Object.hasOwn(CHARS, t) ? CHARS[t] : null;
  if (out === null) return null;
  // A prime hugs its atom; ^ and _ take the next atom, or a group in brackets.
  while (p.i < p.toks.length) {
    const next = skip(p);
    if (next === "'" && t !== "'") out += "'";
    else if (next === '^' || next === '_') {
      // A script on a group of more than one atom ({a+b}^2) has no form here.
      if (t === '{' && out.includes(' ')) return null;
      p.i++;
      const a = arg(p, true);
      if (a === null) return null;
      out += `${next}${a}`;
      continue;
    } else break;
    p.i++;
  }
  return out;
}
// The next token past spaces, not taken.
function skip(p) {
  while (p.i < p.toks.length && /^\s/.test(p.toks[p.i])) p.i++;
  return p.toks[p.i];
}
// A command's argument: a group, or one atom with no scripts; in brackets for a script when it is more than one piece.
function arg(p, script) {
  const t = skip(p);
  if (t === undefined || t === '}' || t === '^' || t === '_') return null;
  if (t !== '{') {
    p.i++;
    return /^[A-Za-z]$|^\d/.test(t) ? t : t.startsWith('\\') && Object.hasOwn(COMMANDS, t.slice(1)) ? COMMANDS[t.slice(1)] : null;
  }
  p.i++;
  const inner = row(p, true);
  if (inner === null || /[,;]/.test(inner)) return null;
  return script && /\s/.test(inner) ? `(${inner})` : inner;
}
// Atoms up to the end, or up to the } that closes a group; null for TeX outside the table.
function row(p, closed) {
  if (++p.depth > MATH_DEPTH) return null;
  const parts = [];
  while (p.i < p.toks.length) {
    if (/^\s/.test(p.toks[p.i])) {
      p.i++;
      continue;
    }
    if (p.toks[p.i] === '}') {
      if (!closed) return null;
      p.i++;
      p.depth--;
      return parts.join(' ');
    }
    const a = atom(p);
    if (a === null) return null;
    parts.push(a);
  }
  p.depth--;
  return closed ? null : parts.join(' ');
}

/** An equation's TeX as Typst maths: \frac, \sqrt, ^, _, Greek and the common relations; any other TeX as a string of it. */
export function typstMath(tex) {
  const t = str(tex).trim();
  const p = { toks: t.match(MATH_TOKEN) ?? [], i: 0, depth: 0 };
  const out = row(p, false);
  return out === null || out === '' ? quote(t) : out;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const SHORT = { strong: '*', em: '_' };
const CALLS = { strong: 'strong', em: 'emph', s: 'strike', u: 'underline' };
const LONG_OF = { '*': 'strong', _: 'emph' };
const WORDY_END = /[\p{L}\p{N}]$/u;
const WORDY_START = /^[\p{L}\p{N}]/u;

// Words in a mark, the spaces around them outside it: *strong* and _emph_ as markup, where they are
// not already open; the others, and a mark inside its own kind, as #strike[…]; and the like. The ;
// ends the call, so no ( [ or . after it reads as more of it.
function marked(kind, s, o) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.slice(0, s.length - s.trimStart().length);
  const trail = s.slice(lead.length + core.length);
  const inner = SHORT[kind] && !o[kind] ? `${SHORT[kind]}${core}${SHORT[kind]}` : `#${CALLS[kind]}[${atStart(core)}];`;
  return `${lead}${inner}${trail}`;
}
// *x* or _x_ between letters is no markup in Typst: there it is #strong[x]; or #emph[x];.
const longForm = (s) => s.replace(/^(\s*)([*_])([\s\S]*)\2(\s*)$/, (_, lead, m, core, trail) => `${lead}#${LONG_OF[m]}[${core}];${trail}`);

// Inline code as `raw`, on one line; code holding a backtick as #raw("…");.
function mono(v) {
  const t = oneLine(str(v));
  if (t === '') return v === '' ? '' : ' ';
  return t.includes('`') ? `#raw(${quote(t)});` : `\`${t}\``;
}

// A web or mail address is #link("url")[words]; a section of this doc (#id) #link(<id>)[words], when a heading has that label.
function link(url, label, c) {
  if (url === null) return label;
  if (url.startsWith('#')) {
    const id = url.slice(1);
    return c.labels.has(id) ? `#link(<${id}>)[${label.trim() === '' ? esc(id) : atStart(label)}];` : label;
  }
  return `#link(${quote(url)})${label.trim() === '' ? '' : `[${atStart(label)}]`};`;
}

/**
 * Prose: a marker [n] the doc's notes hold is #footnote[note]<fn-n> in its place, and
 * #footnote(<fn-n>); where the same note's marker comes again, so a note is written once.
 */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return `#footnote(<fn-${n}>);`;
      c.placed.add(n);
      return `#footnote[${atStart(esc(c.notes[n - 1]))}]<fn-${n}>`;
    })
    .join('');

function leaf(n, c, o) {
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
      case 'link': if (i === firstLink && !o.linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? mono(text) : prose(text, c);
  const open = { ...o };
  for (const w of wraps) {
    out = marked(w, out, open);
    open[w] = true;
  }
  return url === undefined ? out : link(url, out, c);
}

// A run of inline nodes: a *x* or _x_ with a letter against it outside becomes #strong[x]; or #emph[x];.
function run(nodes, c, depth, o) {
  const parts = nodes.map((n) => inline(n, c, depth + 1, o));
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const before = i > 0 && /^[*_]/.test(p) && WORDY_END.test(parts[i - 1]);
    const after = i + 1 < parts.length && /[*_]$/.test(p) && !/\\[*_]$/.test(p) && WORDY_START.test(parts[i + 1]);
    if (before || after) parts[i] = longForm(p);
  }
  return parts.join('');
}

const PLAIN = { linked: false, strong: false, em: false };

/** Inline content as Typst markup, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, o = PLAIN) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return run(unwrap(nodes), c, depth, o);
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (more = {}) => inline(asList(n.children), c, depth + 1, { ...o, ...more });
  switch (str(n.type)) {
    case 'text': return leaf(n, c, o);
    case 'strong': case 'bold': return marked('strong', kids({ strong: true }), o);
    case 'em': case 'italic': return marked('em', kids({ em: true }), o);
    case 'strike': case 's': case 'strikethrough': return marked('s', kids(), o);
    case 'underline': return marked('u', kids(), o);
    case 'code': return mono(codeValue(n));
    case 'link': return o.linked ? kids() : link(safeUrl(str(n.href)), kids({ linked: true }), c);
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const words = unknownRun(n);
      return words ? inline(words, c, depth + 1, o) : esc(objectText(n));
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

// = to ====== by level, the heading's id as a <label> a #link(<id>) can find.
function heading(b, c) {
  const t = atStart(oneLine(inline(body(b), c)));
  if (t === '') return '';
  const id = c.depth === 0 ? c.labelOf.get(b) : undefined;
  return `${'='.repeat(levelOf(b))} ${t}${id ? ` <${id}>` : ''}`;
}

// The lines of `s` under a list item, indented past its mark.
const under = (s, pad) => s.split('\n').map((l) => (l === '' ? '' : pad + l)).join('\n');

// - items, + numbered ones (the first n. when the list starts at n), - ☐ and - ☒ for a checklist;
// each item's blocks under it, indented past its mark: a nested list right under the item's line,
// another block after a blank line.
function list(b, c, ordered = b.ordered === true) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const out = [];
  asList(b.items).forEach((it, i) => {
    const mark = b.task === true ? '-' : ordered ? (i === 0 && start !== 1 ? `${start}.` : '+') : '-';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const pad = ' '.repeat(mark.length + 1);
    out.push(`${mark} ${box}${atStart(oneLine(inline(itemContent(it), c)))}`.trimEnd());
    for (const k of listChildren(it)) {
      const s = block(k, { ...c, depth: c.depth + 1 });
      if (s === '') continue;
      out.push(LIST_TYPES.includes(k.type) ? under(s, pad) : `\n${under(s, pad)}`);
    }
  });
  return out.join('\n');
}

// A #block with a stroke in the tone's colour: the tone's label (and title) in bold, the content, then every block of the body.
const STROKES = { info: 'blue', success: 'green', warning: 'orange', danger: 'red', neutral: 'gray', loss: 'red', peace: 'teal' };
function callout(b, c) {
  const head = `*${esc(calloutLabel(b))}:*`;
  const content = para(inline(body(b), c));
  const inner = join([content ? `${head} ${content}` : head, blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return `#block(stroke: 0.5pt + ${STROKES[calloutTone(b.tone)]}, inset: 8pt, radius: 4pt, width: 100%)[\n${inner}\n]`;
}

// Raw block languages Typst names other than as written.
const LANGS = { 'c++': 'cpp', 'c#': 'csharp', 'f#': 'fsharp', 'objective-c': 'objc' };
// A raw block of the source as written, its fence longer than any run of backticks in it.
function code(source, lang) {
  const src = str(source).replace(/\n+$/, '');
  if (src.trim() === '') return '';
  let longest = 2;
  for (const [ticks] of src.matchAll(/`+/g)) if (ticks.length > longest) longest = ticks.length;
  const fence = '`'.repeat(longest + 1);
  const word = str(lang).trim().split(/\s+/)[0].toLowerCase();
  const l = Object.hasOwn(LANGS, word) ? LANGS[word] : /^[a-z][\w-]*$/.test(word) ? word : '';
  return `${fence}${l}\n${src}\n${fence}`;
}

// Display maths as $ … $ on its own line; an inline equation as $…$ in a paragraph.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? `$ ${typstMath(tex)} $` : `$${typstMath(tex)}$`;
}

function quoteBlock(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  if (t === '' && !cite) return '';
  return `#quote(block: true${cite ? `, attribution: [${atStart(esc(oneLine(cite)))}]` : ''})[${t}]`;
}

// A file inside the doc's folder: no scheme, not from the root or home, no .. part.
const inFolder = (u) => !/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[/\\~]/.test(u) && !/(^|[/\\])\.\.([/\\]|$)/.test(u);
// #image of a file in the doc's folder with its alt; any other address a #link of the alt, as Typst
// reads only local files. With a caption, a #figure. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return lines(esc([alt, cap].filter(Boolean).join('\n\n')));
  const shown = inFolder(url) ? `image(${quote(url)}${alt ? `, alt: ${quote(alt)}` : ''})` : `link(${quote(url)})[${atStart(esc(alt || url))}]`;
  return cap ? `#figure(${shown}, caption: [${atStart(esc(cap))}])` : `#${shown}`;
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && `_${caption}_`]);
}

// #table(columns: n, table.header(…), cells…): each cell's words as a content block on one line.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => Array.from({ length: n }, (_, j) => `[${atStart(oneLine(inline(cellContent(r[j] ?? ''), c)))}]`).join(', ');
  return join(['#table(', `  columns: ${n},`, head.length ? `  table.header(${row(head)}),` : '', ...cells.map((r) => `  ${row(r)},`), ')'], '\n');
}

// The doc's notes are #footnotes at their markers; a note no marker placed, and another footnote
// block's notes, are a numbered list in place, each under its own number.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : `${i + 1}. ${esc(t)}`)), '\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as inline maths.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), (tex) => `$${typstMath(tex)}$`);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quoteBlock(b, c),
  quote: (b, c) => quoteBlock(b, c),
  pullquote: (b, c) => quoteBlock(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '#line(length: 100%)',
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

/** Blocks one level below the context's, inside a block. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

// A label Typst reads: letters, digits, _ - . and :.
const LABEL = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]*$/u;
// A meta value's strings: a string, or a list of strings or of { name }.
const metaList = (v) => (Array.isArray(v) ? v : [v]).map((x) => oneLine(isMap(x) ? str(x.name) : str(x))).filter(Boolean);
const LANG = /^([A-Za-z]{2,3})(?:[-_]([A-Za-z]{2})(?![A-Za-z]))?/;

/**
 * The document as Typst markup: #set document with the doc's title and meta.author, #set text
 * with meta.lang, the title shown (when the doc's first block is no heading saying it), then the
 * blocks, each top-level heading's id its <label>.
 */
export function toTypst(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  // The labels written: fn-n for each note, then each top-level heading's id, the first of each.
  const taken = new Set(notes.map((_, i) => `fn-${i + 1}`));
  const labelOf = new Map();
  for (const b of all) {
    const id = isHeading(b) ? nonblank(b.id) : '';
    if (LABEL.test(id) && !taken.has(id)) {
      taken.add(id);
      labelOf.set(b, id);
    }
  }
  const c = { depth: 0, notes, notesBlock, placed: new Set(), labelOf, labels: new Set(labelOf.values()) };
  const text = join(all.map((b) => block(b, c)));
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const authors = metaList(meta.author);
  const author = authors.length > 1 ? `(${authors.map(quote).join(', ')})` : authors.length ? quote(authors[0]) : '';
  const settings = [named && `title: ${quote(named)}`, author && `author: ${author}`].filter(Boolean).join(', ');
  const lang = LANG.exec(nonblank(meta.lang));
  const head = join([
    settings && `#set document(${settings})`,
    lang ? `#set text(lang: "${lang[1].toLowerCase()}"${lang[2] ? `, region: "${lang[2].toUpperCase()}"` : ''})` : '',
  ], '\n');
  const shown = named && !said ? `#align(center, text(1.6em, weight: "bold")[${atStart(esc(named))}])` : '';
  const out = join([head, shown, text]);
  return out === '' ? '' : `${out}\n`;
}
