// SPDX-License-Identifier: Apache-2.0
// toRst: a PortableDoc document as reStructuredText, for Sphinx and docutils. Each field is read as
// the plain-text writer reads it, as toWikitext and toMan do, so the word test
// (writers-keep-words.test.mjs) holds this writer to the same words. rst cannot nest its inline
// marks: bold inside a link, or bold and italic on one run, is written as its words (or its bold),
// with a notice in `lost`. Text rst would read as markup gets a backslash: * ` _ | at a word's
// edge, every \, and a line opening as a list, a field, a comment or directive (..), a doctest,
// a transition, or ending in ::.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, indent, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

/* ── text ── */

const WORDY = /[\p{L}\p{N}]/u;
/** Text as rst shows it as written: every \ and each * ` _ | not inside a word escaped. */
const esc = (s) => str(s).replace(/\\|[*`_|]/g, (ch, i, all) => (ch === '\\' || !(WORDY.test(all[i - 1] ?? '') && WORDY.test(all[i + 1] ?? '')) ? `\\${ch}` : ch));
// A line rst reads as a list, a field, a comment or directive, a doctest or a transition.
const OPENS = /^(?:\.\.(?:\s|$)|[-+•‣⁃]|:|>>>|\(?(?:\d+|[A-Za-z]|[ivxlcdmIVXLCDM]+|#)[.)](?:\s|$)|([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])\1{3,}$)/;
/**
 * A line that would open a block shows its first character as written (a role we wrote stays); a closing :: is no literal block.
 * A line of backslashes only (text of \\ escaped) gets an escaped space in front, which rst reads as nothing: one more
 * backslash would leave the line all backslashes, still a transition.
 */
const atStart = (s) => (OPENS.test(s) && !/^:(?:ref|doc|math):`/.test(s) ? `${s[0] === '\\' ? '\\ ' : '\\'}${s}` : s).replace(/::$/, ':\\:');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
/** Text inside interpreted text (a link's words, a role's title): only \ ` < > are read there. */
const interp = (s) => s.replace(/[\\`<>]/g, '\\$&');

/** Columns a line takes in a terminal, as docutils counts a title: wide East Asian characters two, marks none. */
const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u;
const width = (s) => [...s].reduce((n, ch) => n + (/\p{M}/u.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1), 0);

/* ── inline: runs of { t, s } (s '' plain, 'b', 'i' or 'code') or { raw, words } markup ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => str((isMap(m) && isMap(m.attrs) ? m.attrs[k] : undefined) ?? (isMap(m) ? m[k] : ''));
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const plain = (t) => [{ t: str(t), s: '' }];
const lose = (c, why) => {
  if (c.lost && !c.lost.includes(why)) c.lost.push(why);
};

/** Prose: a footnote marker [n] the doc's notes hold is a [#note-n]_ reference to the note at the end. */
function prose(t, c, s = '') {
  return str(t)
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return { t: part, s };
      c.used.add(n);
      return { raw: `[#note-${n}]_`, words: '' };
    })
    .filter((r) => r.raw || r.t !== '');
}

/** Runs in one style; rst nests none, so a run already bold, italic or code keeps its own and says so. */
function styled(runs, s, c) {
  return runs.map((r) => {
    if (r.raw !== undefined || r.s === s) return r;
    if (r.s === '') return { ...r, s };
    lose(c, `${s === 'b' ? 'bold' : 'italic'} around ${r.s === 'code' ? 'code' : 'other marks'} is written as the inner mark`);
    return r;
  });
}

/** A link: `words <url>`__ (anonymous, so repeated words never clash), :ref:`words <id>` for a heading's #id. */
function link(href, runs, c) {
  if (runs.some((r) => r.raw !== undefined || r.s !== '')) lose(c, 'a mark inside a link is written as its words');
  const label = oneLine(runs.map((r) => (r.raw !== undefined ? r.words : r.t)).join(''));
  const url = safeUrl(href);
  if (url === null) return runs;
  const id = url.startsWith('#') ? url.slice(1) : '';
  if (id && c.labels.has(id)) return [{ raw: label ? `:ref:\`${interp(label)} <${id}>\`` : `:ref:\`${id}\``, words: label }];
  const u = url.replace(/[\s<>`\\]/g, (ch) => encodeURIComponent(ch));
  return [{ raw: label ? `\`${interp(label)} <${u}>\`__` : `\`<${u}>\`__`, words: label }];
}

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
      case 'bold': case 'strong': f.add('b'); break;
      case 'italic': case 'em': f.add('i'); break;
      case 'underline': case 'strike': case 's': case 'strikethrough': lose(c, 'underline and strikethrough have no rst form: written as their words'); break;
      case 'code': f.add('code'); break;
      case 'link': if (i === firstLink && !linked) url = markAttr(m, 'href'); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  if (f.size > 1) lose(c, 'rst nests no marks: a run both bold and italic, or code and bold, keeps one');
  const s = f.has('code') ? 'code' : f.has('b') ? 'b' : f.has('i') ? 'i' : '';
  const runs = s === 'code' ? [{ t, s }] : prose(t, c, s);
  return url === undefined ? runs : link(url, runs, c);
}

/** Inline content as runs, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, c, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return plain(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inline(n, c, depth + 1, linked));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = (inLink = linked) => inline(asList(n.children), c, depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked);
    case 'strong': case 'bold': return styled(kids(), 'b', c);
    case 'em': case 'italic': return styled(kids(), 'i', c);
    case 'underline': case 'strike': case 's': case 'strikethrough':
      lose(c, 'underline and strikethrough have no rst form: written as their words');
      return kids();
    case 'code': return [{ t: codeValue(n), s: 'code' }];
    case 'link': return linked ? kids() : link(str(n.href), kids(true), c);
    case 'wikilink': {
      const words = oneLine(str(n.alias) || inlineText(n.children) || str(n.target));
      const page = oneLine(str(n.target));
      if (linked || page === '') return plain(words);
      // Sphinx's :doc: role links a page of the project by its name.
      return [{ raw: words === page ? `:doc:\`${interp(page)}\`` : `:doc:\`${interp(words)} <${interp(page)}>\``, words }];
    }
    case 'blockref': return plain(`^${str(n.anchor)}`);
    case 'tag': return plain(`#${str(n.name)}`);
    case 'chip': return plain([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return plain(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked) : plain(objectText(n));
    }
  }
}

// What may stand before an inline start-string and after an end-string; else `\ ` parts them.
const BEFORE_OK = /[\s'"([{<\-/:]/;
const AFTER_OK = /[\s'")\]}>\-/:.,;!?]/;
const WRAP = { b: '**', i: '*' };

/** Runs as rst: same-styled runs joined, a styled run's spaces outside its marks, markup parted from words by `\ `. */
function render(runs, c) {
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (r.raw === undefined && last && last.raw === undefined && last.s === r.s) last.t += r.t;
    else merged.push(r.raw === undefined ? { ...r } : r);
  }
  const pieces = [];
  for (const r of merged) {
    if (r.raw !== undefined) {
      pieces.push({ out: r.raw, markup: true });
      continue;
    }
    // A run's white space at each end, cut with trimStart and trimEnd (the same characters \s holds): a lazy
    // regex for it tried each space inside the run against the rest of it, a square on a long run of spaces.
    const rest = r.t.trimStart();
    const inner = rest.trimEnd();
    const lead = r.t.slice(0, r.t.length - rest.length);
    const trail = rest.slice(inner.length);
    const literal = r.s === 'code' && inner !== '' && !inner.includes('``') && !/^`|[`\\]$/.test(inner);
    if (r.s === 'code' && inner !== '' && !literal) lose(c, 'code holding `` or opening or closing with ` is written as escaped text');
    if (lead) pieces.push({ out: esc(lead), markup: false });
    if (inner === '' || r.s === '' || (r.s === 'code' && !literal)) pieces.push({ out: esc(inner), markup: false });
    else pieces.push({ out: literal ? `\`\`${oneLine(inner)}\`\`` : `${WRAP[r.s]}${esc(inner)}${WRAP[r.s]}`, markup: true });
    if (trail) pieces.push({ out: esc(trail), markup: false });
  }
  const shown = pieces.filter((p) => p.out !== '');
  let out = '';
  shown.forEach((p, i) => {
    if (p.markup && out !== '' && !BEFORE_OK.test(out[out.length - 1])) out += '\\ ';
    out += p.out;
    const next = shown[i + 1];
    if (p.markup && next && !next.markup && !AFTER_OK.test(next.out[0])) out += '\\ ';
  });
  return out;
}

/** A paragraph of inline content on one line. */
const para = (nodes, c) => atStart(oneLine(render(inline(nodes, c), c)));
const bold = (s, c) => render([{ t: oneLine(s), s: 'b' }], c);

/* ── blocks ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};
const FIXED = { h1: 1, h2: 2, h3: 3 };
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(FIXED, b.type));
// A label rst and Sphinx read whole: letters and digits, with . _ - + between.
const LABEL = /^[\p{L}\p{N}](?:[._+-]?[\p{L}\p{N}])*$/u;
const labelOf = (b) => (typeof b.id === 'string' && LABEL.test(b.id.trim()) ? b.id.trim() : '');

/** The ids of the doc's headings, each a label a :ref: may name. */
function headingLabels(x, out = new Set(), depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return out;
  if (Array.isArray(x)) for (const y of x) headingLabels(y, out, depth + 1);
  else if (isMap(x)) {
    if (isHeading(x) && labelOf(x)) out.add(labelOf(x));
    for (const v of Object.values(x)) if (v && typeof v === 'object') headingLabels(v, out, depth + 1);
  }
  return out;
}

// Section underlines, one a rank. A heading's rank is its level among those open above it, so a
// level skipped (h1 then h3) never reads as inconsistent.
const ADORN = ['=', '-', '~', '^', '"', "'"];
function heading(b, c, fixed) {
  const text = para(body(b), c);
  if (text === '') return '';
  const label = labelOf(b);
  // rst has sections only at the top: a heading in a list or a callout is a rubric.
  if (!c.top) return join([`.. rubric:: ${text}`, label && `   :name: ${label}`], '\n');
  const open = c.sections;
  const level = levelOf(b, fixed);
  while (open.length && open[open.length - 1] >= level) open.pop();
  open.push(level);
  const line = ADORN[Math.min(open.length, ADORN.length) - 1].repeat(Math.max(width(text), 4));
  return join([label && `.. _${label}:`, `${text}\n${line}`]);
}

// * items, #. numbered from 1, else each its number; a checklist's box ☐ or ☑. An item's blocks
// follow it, indented to its text, with a blank line around them.
function list(b, c, ordered = b.ordered === true) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  let loose = false;
  const items = asList(b.items).map((it, i) => {
    const marker = !ordered ? '*' : start === 1 ? '#.' : `${start + i}.`;
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☑ ' : '☐ ') : '';
    const text = para(itemContent(it), c);
    const kids = listChildren(it).map((k) => block(k, { ...c, depth: c.depth + 1, top: false })).filter((k) => k !== '');
    const first = `${marker} ${box}${text}`.trimEnd();
    if (!kids.length) return first;
    loose = true;
    return `${first}\n\n${indent(kids.join('\n\n'), marker.length + 1)}`;
  });
  return items.join(loose ? '\n\n' : '\n');
}

// Sphinx's admonitions; another tone is the nearest of them.
const ADMONITIONS = new Set(['attention', 'caution', 'danger', 'error', 'hint', 'important', 'note', 'tip', 'warning']);
const TONES = { info: 'note', neutral: 'note', success: 'tip', check: 'tip', question: 'hint', warn: 'warning', alert: 'warning', loss: 'danger', critical: 'danger', failure: 'error', fail: 'error' };
// .. note:: and its kin: the title in bold, the content, then every block of the body, indented.
// A tone is looked up among TONES' own names only, so constructor or __proto__ is a note, not a directive
// named after an inherited member.
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const kind = ADMONITIONS.has(tone) ? tone : Object.hasOwn(TONES, tone) ? TONES[tone] : 'note';
  const inner = { ...c, depth: c.depth + 1, top: false };
  const title = oneLine(nonblank(b.title));
  const parts = join([title && bold(title, c), para(body(b), c), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, inner))]);
  // An empty callout holds an empty comment: docutils wants a directive's content.
  return `.. ${kind}::\n\n${indent(parts === '' ? '..' : parts, 3)}`;
}

// Languages Pygments names; another is written as text.
const LANGS = new Set('bash c clojure cpp csharp css dart diff docker dockerfile elixir erlang go graphql haskell html ini java javascript js json jsx kotlin latex lua make makefile markdown matlab nginx objective-c ocaml perl php powershell protobuf python py r ruby rust scala scss sh shell sql swift tex text toml ts tsx typescript vb xml yaml yml zsh'.split(' '));
function code(source, lang) {
  const text = str(source).replace(/\r\n?/g, '\n');
  // Its line ends at the end cut by a walk back from it: /\n+$/ tried every run of them inside the code again.
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end--;
  const src = text.slice(0, end);
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  return `.. code-block:: ${LANGS.has(l) ? l : 'text'}\n\n${indent(src, 3)}`;
}

/** An equation: .. math:: when displayed, :math:`tex` inline; TeX a role cannot hold is displayed. */
function math(tex, display) {
  const t = str(tex).trim();
  if (t === '') return '';
  return display || t.includes('`') || t.endsWith('\\') ? `.. math::\n\n${indent(t, 3)}` : `:math:\`${t}\``;
}

const SIZE = /^\d+(?:\.\d+)?(?:px|%|em|ex|pt|pc|cm|mm|in)?$/;
const size = (v) => {
  const s = str(v).trim();
  return SIZE.test(s) ? (/\d$/.test(s) ? `${s}px` : s) : '';
};
// .. image:: (.. figure:: with a caption) at a safe address with :alt:, :width: and :height:;
// an unsafe address is left out, its alt and caption kept as words.
function image(b, c, caption) {
  const url = safeImageUrl(b.src);
  const alt = oneLine(str(b.alt));
  const cap = caption === undefined ? '' : para(caption, c);
  if (url === null) return join([alt && atStart(esc(alt)), cap]);
  // A space ends the address and a closing _ makes it a reference: both are written encoded.
  const addr = url.replace(/\s/g, (ch) => encodeURIComponent(ch)).replace(/_$/, '%5F');
  const opts = [alt && `:alt: ${alt}`, size(b.width) && `:width: ${size(b.width)}`, size(b.height) && `:height: ${size(b.height)}`].filter(Boolean).map((o) => `   ${o}`);
  return [`.. ${cap ? 'figure' : 'image'}:: ${addr}`, ...opts, ...(cap ? ['', indent(cap, 3)] : [])].join('\n');
}

// .. list-table::, its head as the header row; each row a * of - cells.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => Array.from({ length: n }, (_, j) => `${j ? '  ' : '* '}- ${para(cellContent(r[j] ?? ''), c)}`.trimEnd()).join('\n');
  const rows = [...(head.length ? [head] : []), ...cells].map(row).join('\n');
  return join(['.. list-table::', head.length ? '   :header-rows: 1' : '', `\n${indent(rows, 3)}`], '\n');
}

// The doc's notes are written at the end, each a [#note-n] its markers name; another notes block, here.
function footnote(b, c) {
  if (b === c.notesBlock) return '';
  return join(asList(b.notes).map((note, i) => (isMap(note) && oneLine(str(note.text)) ? `[${i + 1}] ${esc(oneLine(str(note.text)))}` : '')));
}

// An indented block quote, after an empty comment so no list or directive above takes it; the cite as its attribution.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(body(b), c);
  const who = oneLine(cite);
  const inner = join([t, who && `-- ${esc(who)}`]);
  return inner === '' ? '' : `..\n\n${indent(inner, 3)}`;
}

// Another block: its plain text as paragraphs, each equation in it as :math:.
const inlineMath = (tex) => (tex === '' || /`|\\$/.test(tex) ? esc(tex) : `:math:\`${tex}\``);
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => atStart(oneLine(esc(p))))), inlineMath);

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: (b, c) => para(body(b), c),
  ingress: (b, c) => para(body(b), c),
  eyebrow: (b, c) => para(body(b), c),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), b.lang),
  'code-tabs': (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && bold(str(t.label), c), code(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language || t.lang)]))),
  diff: (b) => join([atStart(esc(oneLine([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([nonblank(b.title) && bold(str(b.title), c), blocks(asList(fieldOf(b, 'children')), c), atStart(esc(oneLine(str(b.footer))))]),
  equation: (b) => math(b.tex, b.display === true),
  expandable: (b, c) => join([nonblank(b.summary) && bold(str(b.summary), c), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks: at the top a heading in a tab stays a section.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([nonblank(t.label) && bold(str(t.label), c), blocks(asList(t.blocks), c)]))),
  image: (b, c) => image(b, c),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, c, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', nonblank(b.caption) && render([{ t: oneLine(str(b.caption)), s: 'i' }], c)])),
  table,
  footnote,
  // A transition stands only between two blocks at the top; toRst drops one anywhere else.
  divider: (b, c) => (c.top ? '----' : ''),
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
  } catch {
    return '';
  }
}

/** Blocks one level below the context's. */
function blocks(list, c) {
  const inner = { ...c, depth: c.depth + 1 };
  return join(asList(list).map((b) => block(b, inner)));
}

/**
 * The document as reStructuredText for Sphinx: the title over- and underlined with = (`title:
 * false` leaves it out; a doc whose first block is a heading saying it has none), then the blocks,
 * then the footnotes. `lost`, an array, gets a line for each thing rst could not say as the doc did.
 */
export function toRst(doc, { title = true, lost } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, top: true, notes, notesBlock, used: new Set(), labels: headingLabels(all), sections: [], lost: Array.isArray(lost) ? lost : null };
  const parts = [];
  if (title && named && !said) {
    const t = atStart(esc(named));
    const bar = '='.repeat(Math.max(width(t), 4));
    parts.push({ kind: 'heading', out: `${bar}\n${t}\n${bar}` });
  }
  for (const b of all) parts.push({ kind: isHeading(b) ? 'heading' : isMap(b) && b.type === 'divider' ? 'divider' : 'other', out: block(b, c) });
  for (const [i, t] of notes.entries()) if (t !== '') parts.push({ kind: 'other', out: `.. [#note-${i + 1}] ${atStart(esc(t))}` });
  // A transition between two other blocks only: never first, last, next to a heading or to another.
  const shown = parts.filter((p) => p.out !== '');
  const kept = shown.filter((p, i) => p.kind !== 'divider' || (shown[i - 1]?.kind === 'other' && shown[i + 1]?.kind === 'other'));
  const out = join(kept.map((p) => p.out));
  return out === '' ? '' : `${out}\n`;
}
