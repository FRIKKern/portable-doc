// SPDX-License-Identifier: Apache-2.0
// render --format fountain: a doc as a Fountain screenplay for Highland, Beat, Slugline or Final Draft:
// a title page from the title and meta; headings above the scene level (the level of the first INT.,
// EXT., EST. or I/E heading, else the fourth) as # sections, scene headings in capitals or forced with
// .; a quote led by a name in capitals as a cue over its dialogue, italic lines as (parentheticals);
// paragraphs as action, a capitals line ending TO: as a > transition; a note callout as a = synopsis,
// others as [[notes]]; dividers as ===. Other blocks have no Fountain form: their plain text is action.
// Doc text goes through one escape, esc (\ before * _ \, a zero-width space in [[ ]] and longer runs); guard forces
// with ! each action line that would read as other syntax; apart puts a zero-width space between a / and a * side by side, so no
// /* boneyard */ forms where a mark meets a /. This file is the whole of the writer.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { body } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { fieldOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from '../util.js';
import { heldText } from '../confluence.js';

/**
 * Doc text as Fountain shows it as written: the one escape every word of the doc goes through. Each [ or ]
 * that the same bracket follows, past any zero-width spaces, gets one zero-width space more, so a run of
 * brackets holds no [[ or ]] to read as a note and fromFountain, taking that one space out, reads the
 * doc's own spaces back as they were. Where two texts meet, joinRuns does the same.
 */
const esc = (s) => str(s).replace(/[\\*_]/g, '\\$&').replace(/([[\]])(?=\u200b*\1)/g, '$1\u200b');
const SCENE = /^(?:INT\.?\/EXT|INT|EXT|EST|I\/E)[. ]/i;
const caps = (s) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
// An action line that Fountain would read as other syntax gets the ! that forces action.
const guard = (l) => (/^[.!@~>=#]/.test(l.trimStart()) || SCENE.test(l.trimStart()) || caps(l) ? `!${l}` : l);
// A line fromFountain reads as the start of a title page: Key: value, the key letters and spaces.
const KEY_LINE = /^[A-Za-z][A-Za-z ]*:/;
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const linesOf = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const action = (s) => linesOf(s).map(guard).join('\n');

// Inline output is built as runs [lead, core, trail]: the white space trim() cuts at each end, and the
// words between (core '' when the run is white space alone, all of it in lead). A mark wraps the core
// and leaves the white space outside it; each piece of text is cut once, where it is made, so a mark on
// a mark, or many marks on one text, never cut the text again.
function cut(s) {
  const core = s.trim();
  if (core === '') return [s, '', ''];
  const lead = s.length - s.trimStart().length;
  return [s.slice(0, lead), core, s.slice(lead + core.length)];
}
const wrap = (m, run) => (run[1] === '' ? run : [run[0], `${m}${run[1]}${m}`, run[2]]);
// A run's ends: the first and last character of its core past any zero-width spaces, '' when the core is
// zero-width spaces alone or empty. Read once from a run's own text and kept on the run, as r[3] and r[4]; a run joined from runs
// gets its ends from theirs (joinRuns), so no text is read again at each level of nested inline nodes.
function ends(r) {
  if (r.length < 5) {
    const core = r[1];
    let i = 0;
    while (core[i] === '\u200b') i++;
    let j = core.length - 1;
    while (j >= i && core[j] === '\u200b') j--;
    r[3] = i < core.length ? core[i] : '';
    r[4] = i < core.length ? core[j] : '';
  }
  return r;
}
// Runs side by side as one run, with one zero-width space more before a bracket that, past any zero-width
// spaces, follows the same bracket where the runs before it end: what esc gives such a bracket in one text,
// so two texts never meet in a [[ or ]]. One pass over the runs' kept ends, carrying the bracket the runs so
// far end in; the joined run keeps its own ends, white space between runs being the end where one shows.
function joinRuns(runs) {
  const out = ['', '', ''];
  let tail = '';
  let first;
  let last = '';
  let seen = false;
  let gap = false;
  for (let r of runs) {
    ends(r);
    if (r[0] !== '') {
      tail = '';
      gap = seen;
    }
    if (r[1] !== '') {
      if (r[3] !== '') {
        if (r[3] === tail) r = [r[0], `\u200b${r[1]}`, r[2], r[3], r[4]];
        tail = r[4] === '[' || r[4] === ']' ? r[4] : '';
      }
      if (gap) {
        first ??= ' ';
        last = ' ';
      }
      if (first === undefined && r[3] !== '') first = r[3];
      if (r[4] !== '') last = r[4];
      seen = true;
      gap = false;
    }
    if (r[2] !== '') {
      tail = '';
      gap = seen;
    }
    append(out, r);
  }
  out[3] = first ?? '';
  out[4] = last;
  return out;
}
// Run b after run a, into a (a fresh run of the caller's).
function append(a, b) {
  if (b[1] === '') a[a[1] === '' ? 0 : 2] += b[0];
  else if (a[1] === '') [a[0], a[1], a[2]] = [a[0] + b[0], b[1], b[2]];
  else [a[1], a[2]] = [a[1] + a[2] + b[0] + b[1], b[2]];
  return a;
}

/* ── inline ── */

const MARKS = { strong: '**', em: '*', u: '_' };
const MARK_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', underline: 'u', u: 'u' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
// Fountain has no links: the words, then a safe address in parentheses, as plain text writes one.
function link(href, label) {
  const url = safeUrl(href);
  const words = esc(oneLine(str(label)));
  if (url === null || url.startsWith('#')) return words;
  return words === '' || words === esc(url) ? esc(url) : `${words} (${esc(url)})`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') text = markAttr(m, 'fallback');
  }
  const run = cut(url !== undefined ? link(url, text) : esc(text));
  if (run[1] === '' || !wraps.length) return run;
  let open = '';
  let close = '';
  for (const w of wraps) {
    open = MARKS[w] + open;
    close += MARKS[w];
  }
  return [run[0], open + run[1] + close, run[2]];
}

/** Inline content as Fountain, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  const [lead, core, trail] = runOf(nodes, depth, linked);
  return lead + core + trail;
}

/** Inline content as one run (cut): what inline writes, with the white space at its ends apart. */
function runOf(nodes, depth, linked) {
  if (depth >= MAX_VALUE_DEPTH) return cut(esc(TOO_DEEP));
  if (typeof nodes === 'string' || typeof nodes === 'number') return cut(esc(str(nodes)));
  if (Array.isArray(nodes)) {
    const runs = unwrap(nodes).map((n) => runOf(n, depth + 1, linked));
    return joinRuns(runs);
  }
  if (!isMap(nodes)) return ['', '', ''];
  const n = nodes;
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return wrap(MARKS[MARK_OF[type]], runOf(asList(n.children), depth + 1, linked));
  switch (type) {
    case 'text': return leaf(n, linked);
    case 'code': return cut(esc(codeValue(n)));
    case 'link': return linked ? runOf(asList(n.children), depth + 1, linked) : cut(link(str(n.href), inlineText(asList(n.children))));
    case 'hardBreak': case 'break': return ['\n', '', ''];
    case 'wikilink': return cut(esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim()));
    case 'blockref': return cut(esc(`^${str(n.anchor)}`));
    case 'tag': return cut(esc(`#${str(n.name)}`));
    case 'chip': return cut(esc([str(n.text), str(n.note)].filter(Boolean).join(' — ')));
    case 'valueref': return cut(esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback)));
    default: {
      const run = unknownRun(n);
      return run ? runOf(run, depth + 1, linked) : cut(esc(objectText(n)));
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
function heading(b, c) {
  const t = oneLine(inline(body(b)));
  if (t === '') return '';
  if (SCENE.test(t)) return t.toUpperCase();
  return levelOf(b) >= c.scene ? `.${t}` : `${'#'.repeat(Math.min(3, levelOf(b)))} ${t}`;
}

// A line in italics alone, as a parenthetical: its words in ( ), once.
const ITALIC = /^\*(?!\*)(.*[^\\])\*$/;
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const lines = linesOf(inline(body(b)));
  const source = cite ? guard(`— ${esc(oneLine(cite))}`) : '';
  const [cue, ...said] = lines;
  if (!said.length || !caps(cue) || SCENE.test(cue) || /^[.!@~>=#]/.test(cue) || cue.endsWith('TO:') || cue.length > 60) return join([lines.map(guard).join('\n'), source]);
  const dialogue = said.map((l) => {
    const m = ITALIC.exec(l);
    if (!m || /(?<!\\)\*/.test(m[1])) return l;
    return /^\(.*\)$/.test(m[1]) ? m[1] : `(${m[1]})`;
  });
  return join([[cue, ...dialogue].join('\n'), source]);
}

function paragraph(b) {
  const lines = linesOf(inline(body(b)));
  if (lines.length === 1 && caps(lines[0]) && lines[0].endsWith('TO:')) return `> ${lines[0]}`;
  return lines.map(guard).join('\n');
}

// A note callout is a = synopsis; any other a [[note]] led by its tone's label. Its body follows.
function callout(b, c) {
  const words = oneLine(inline(body(b)));
  const rest = blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  if (str(b.tone).trim().toLowerCase() === 'note') {
    const line = [esc(oneLine(nonblank(b.title))), words].filter(Boolean).join(' — ');
    return join([line && `= ${line}`, rest]);
  }
  const inside = `${esc(calloutLabel(b))}${words && `: ${words}`}`;
  return join([`[[${inside}${endsInBracket(inside) ? ' ' : ''}]]`, rest]);
}
// Whether `s` ends in a ], past any zero-width spaces: a note's ]] right after it would read as one ] too
// many, so a space goes between.
function endsInBracket(s) {
  let j = s.length - 1;
  while (s[j] === '\u200b') j--;
  return s[j] === ']';
}

// A block Fountain has no form for: its plain text as action, each equation in it as its TeX.
const fallback = (b) => heldText(b, (t) => action(esc(t)), esc);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph,
  ingress: paragraph,
  eyebrow: paragraph,
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  callout,
  expandable: (b, c) => join([action(esc(str(b.summary))), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([action(esc(str(t.label))), blocks(asList(t.blocks), c)]))),
  divider: () => '===',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return guard(esc(TOO_DEEP));
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

/* ── title page ── */

const field = (v) => esc(oneLine(str(v).replace(/[\x00-\x1f\x7f]/g, ' ')));
function titlePage(doc) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const title = field(doc.title ?? meta.title);
  const named = meta.author ?? meta.authors;
  const authors = (Array.isArray(named) ? named : [named]).map(field).filter(Boolean);
  const date = field(meta.date);
  const rows = [
    title && `Title: ${title}`,
    authors.length && 'Credit: Written by',
    authors.length === 1 ? `Author: ${authors[0]}` : authors.length ? `Authors:\n${authors.map((a) => `    ${a}`).join('\n')}` : '',
    date && `Draft date: ${date}`,
  ];
  return rows.filter(Boolean).join('\n');
}

// A / and a * side by side, past any zero-width spaces, get one zero-width space more between them, so
// a / before a mark's * and a * after it before a / never meet in a /* or */ that reads as a boneyard and
// drops the words between; fromFountain, taking that one space out, reads the doc's own spaces back as they were.
const apart = (s) => s.replace(/\/(?=\u200b*\*)/g, '/\u200b').replace(/\*(?=\u200b*\/)/g, '*\u200b');

/**
 * The document as a Fountain screenplay: the title page, a blank line, then the script. `body: true`
 * leaves the title page out, as Zim's body does: the script alone, for a writer that reads only the
 * doc's words.
 */
export function toFountain(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const first = all.find((b) => isHeading(b) && SCENE.test(inlineText(body(b)).trim()));
  // The scene level, read once: a level written as a long run of digits is read in one pass.
  const scene = first ? levelOf(first) : 4;
  const out = join(all.map((b) => block(b, { depth: 0, scene })));
  const page = bare || !isMap(doc) ? '' : titlePage(doc);
  // With no title page before it, a first line that reads as Key: value would open one and take the
  // script's first block into the meta: it gets the ! that forces action, which fromFountain drops.
  const text = out === '' ? '' : `${!page && KEY_LINE.test(out) ? '!' : ''}${out}\n`;
  return apart(page ? `${page}\n\n${text}` : text);
}

export const writer = {
  order: 226,
  format: {
    // Not a playground tab yet.
    name: 'fountain', writer: '@portable-doc/text toFountain', about: 'a Fountain screenplay for Highland, Beat or Final Draft', key: 'fountain', ending: 'fountain', mcp: true, options: [], flags: [],
    write: (doc) => toFountain(doc),
  },
  registry: [
    // Fountain: the script without its title page, whose Credit: Written by is no word of the doc's, as Zim's row writes its body.
    { order: 206, name: 'Fountain', package: '@portable-doc/text', export: 'toFountain', writes: 'fountain', write: (blocks) => ({ output: toFountain(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Fountain reader yet, it is unread and packages/text/fountain-writer.test.mjs pins the form.
const PINNED = (what) => `no Fountain reader here yet: packages/text/fountain-writer.test.mjs pins its ${what}`;
const DROPPED = (what) => `Fountain has no ${what}: its plain text is written as action lines, the form dropped`;

// What each writers-keep test reads of this file's registry writer, by test: the losses it declares
// (unread, excused, ...) and how the format shows what a test checks. A test-side declaration, kept
// out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Fountain: {
    anchors: { noAnchors: 'a screenplay has no links, so no place a link can land' },
    'block-ids': { noAnchors: 'a screenplay has no links, so no block can carry an id' },
    callouts: { unread: PINNED('callouts (a note callout a = synopsis with no label, any other a [[note]] led by its label)') },
    code: { unread: DROPPED('code block') },
    'code-tabs': { unread: DROPPED('code block') },
    diagrams: { unread: DROPPED('diagram') },
    embeds: { unread: DROPPED('embed') },
    equations: { unread: DROPPED('math: an equation is its TeX') },
    escape: { unread: PINNED('escapes (a backslash before * _ and \\, a ! before a line that would read as syntax)') },
    expandables: { marks: { mark: /^[ \t]*(\S.*)$/m } },
    footnotes: { unread: DROPPED('footnote') },
    images: { unread: DROPPED('image') },
    'item-blocks': { unread: DROPPED('list') },
    'link-words': { unread: PINNED("links: a link's words, then a safe address in parentheses") },
    lists: { unread: DROPPED('list') },
    marks: { unread: PINNED('marks (*italic*, **bold** and _underline_; others as their words)') },
    meta: { unread: PINNED('title page (Title, Credit, Author and Draft date); the registry writes the script alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: every line is a heading, cue, dialogue or action; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (a cue over its dialogue when the first line is a name in capitals, else action)') },
    spans: { unread: DROPPED('table: a table with spans') },
    stats: { unread: DROPPED('form for such blocks') },
    steps: { form: null },
    terminal: { unread: DROPPED('terminal') },
    title: { unread: PINNED("title page; the registry writes the script alone, and Fountain has no place for a language") },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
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
