// SPDX-License-Identifier: Apache-2.0
// fromDita: a DITA topic, concept, task or reference, as DITA-OT reads it, as a doc.
//   <title>, xml:lang, <prolog>          the doc's title and meta.lang; author as meta.author, critdates'
//                                        created as meta.date and its last revised as meta.modified
//   shortdesc, p, cmd                    a paragraph; a p of outputclass hN (toDita's deeper heading) a heading;
//                                        a plain shortdesc of just the first words after it, as toDita writes, none
//   section, example, refsyn, topic      a heading one level down (h2 first), its id kept, then its blocks
//   ul, ol, sl, dl, steps, substeps,     a list; ol, steps and substeps numbered, each step its cmd then
//   choices, related-links               its info; a ul of outputclass checklist a checklist
//   note type                            a callout of the type's tone, its title kept
//   codeblock, pre, screen               code, outputclass language-x its language
//   simpletable, table (CALS)            a table, the thead or sthead row its head
//   lq                                   a quote; a last <p> of only a <cite> its cite
//   xref href, link                      a link: #topic/id as #id, file.dita#id kept as a relative address
//                                        (a space, < or > in an address kept as its percent escape)
//   image href alt, fig title            an image, kept only as a relative address inside the folder or a web
//                                        address (never fetched or read); a fig's title a caption under it
//   b uicontrol, i cite, codeph and kin  bold, italic, code; line-through struck; fn a footnote
// A conref, conkeyref or coderef is never resolved: the element keeps its own words, one notice. Any other
// element keeps its words, one markup_kept_as_text notice per name. docbook-import.js's xmlTree reads the
// file on the import's meter: a DOCTYPE is never read, an entity it declares never expanded (one notice), and
// the words past the budget are one paragraph. A table is charged its whole grid before it is built, and one
// past the budget is its words. The tree is written as Markdown and read with readMarkdown on the same meter.

import { firstWords } from './dita.js';
import { rootSaid, xmlTree } from './docbook-import.js';
import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const ROOTS = new Set(['topic', 'concept', 'task', 'reference']);
const SECTIONS = new Set([...ROOTS, 'section', 'example', 'refsyn']);
const BODIES = new Set(['body', 'conbody', 'taskbody', 'refbody', 'abstract', 'bodydiv', 'sectiondiv', 'div', 'context', 'prereq', 'result', 'postreq', 'steps-informal', 'info', 'stepresult', 'stepxmp', 'tutorialinfo', 'itemgroup', 'li', 'dd']);
const PARAS = new Set(['p', 'shortdesc', 'cmd', 'lines', 'equation-block']);
const ORDERED = new Set(['ol', 'steps', 'substeps']);
const LISTS = new Set([...ORDERED, 'ul', 'sl', 'dl', 'steps-unordered', 'choices', 'related-links', 'linklist', 'linkpool']);
const CODEBLOCKS = new Set(['codeblock', 'pre', 'screen', 'msgblock']);
const BLOCKS = new Set([...SECTIONS, ...BODIES, ...PARAS, ...LISTS, ...CODEBLOCKS, 'note', 'simpletable', 'table', 'choicetable', 'lq', 'fig', 'image']);
const BOLD = new Set(['b', 'uicontrol']);
const ITALIC = new Set(['i', 'cite']);
const CODE = new Set(['codeph', 'tt', 'filepath', 'cmdname', 'option', 'parmname', 'apiname', 'varname', 'systemoutput', 'userinput', 'msgph', 'kwd']);
const WORDS = new Set(['ph', 'keyword', 'term', 'tm', 'sup', 'sub', 'u', 'abbreviated-form', 'wintitle', 'equation-inline', 'text', 'linktext', 'q', 'xref', 'link', 'fn', 'menucascade', 'line-through', ...BOLD, ...ITALIC, ...CODE]);
// A title is read by the element it names, a desc by its fig; prolog by the doc's meta.
const SKIP = new Set(['title', 'prolog', 'titlealts', 'indexterm', 'draft-comment', 'required-cleanup', 'data', 'data-about', 'alt', 'desc', 'coderef']);
const ROWS = new Set(['row', 'strow', 'sthead', 'chrow', 'chhead']);
const CELLS = new Set(['entry', 'stentry', 'choption', 'chdesc', 'choptionhd', 'chdeschd']);
// DITA's note types by the callout tone they read as; any other is info.
const TONES = { tip: 'success', fastpath: 'success', warning: 'warning', attention: 'warning', restriction: 'warning', trouble: 'warning', caution: 'danger', danger: 'danger' };
const PUNCT = /[!-/:-@[-`{-~]/g;

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const esc = (s) => s.replace(PUNCT, '\\$&');

// Markdown reads a * or ~ run as a marker only where it flanks its words: a closer after punctuation
// closes before a space or punctuation, never before a letter (a*.b*, *a.*b), and an opener before
// punctuation opens only after one. Where written pieces meet so, the letter beside the run is written
// as a character reference, which Markdown reads as punctuation for flanking and as the letter in the
// words, so the marks read back. Text is escaped before this, so no & here is the file's own.
const SPACE = /^[\s\p{Zs}]$/u;
const PUNCT_CHAR = /^[\p{P}\p{S}]$/u;
/** 'space', 'punct' or 'word': how Markdown classes a character for flanking; '' (an edge) is space. */
const kind = (c) => (c === '' || SPACE.test(c) ? 'space' : PUNCT_CHAR.test(c) ? 'punct' : 'word');
const isMarker = (c) => c === '*' || c === '~';
const charRef = (c) => `&#${c.codePointAt(0)};`;
// A code point the Markdown reader (markdown-it's isValidEntityCode) takes from a &#N; reference: never a
// control, a surrogate or a noncharacter, which it reads as U+FFFD. One it would not is left as written,
// its mark read as on a line that holds it, so the character is never lost.
const referable = (c) => {
  const n = c.codePointAt(0);
  return !(n <= 8 || n === 11 || (n >= 14 && n <= 31) || (n >= 0x7f && n <= 0x9f) || (n >= 0xd800 && n <= 0xdfff) || (n >= 0xfdd0 && n <= 0xfdef) || (n & 0xfffe) === 0xfffe || n > 0x10ffff);
};
/** The code point that ends at `end` in s: a whole surrogate pair, never half. */
const pointBefore = (s, end) => {
  if (end <= 0) return '';
  const low = s.charCodeAt(end - 1);
  return end >= 2 && low >= 0xdc00 && low <= 0xdfff && (s.charCodeAt(end - 2) & 0xfc00) === 0xd800 ? s.slice(end - 2, end) : s[end - 1];
};
const pointAt = (s, at) => (at < s.length ? String.fromCodePoint(s.codePointAt(at)) : '');
/** The start of the run of one marker character that ends at `end` in s (end itself when none), an escaped first character left out. */
const runStart = (s, end) => {
  const c = s[end - 1];
  if (!isMarker(c)) return end;
  let k = end - 1;
  while (k > 0 && s[k - 1] === c) k--;
  let slashes = 0;
  while (k - slashes > 0 && s.charCodeAt(k - slashes - 1) === 0x5c) slashes++;
  return k + (slashes % 2);
};
/** The end of the run of one marker character that starts at `at` in s (at itself when none). */
const runEnd = (s, at) => {
  if (!isMarker(s[at])) return at;
  let k = at + 1;
  while (k < s.length && s[k] === s[at]) k++;
  return k;
};
/**
 * Pieces of one line of Markdown joined, each meeting of a marker run with a word beside it made to flank.
 * Exported for its linear-time test (dita-flanking.test.mjs); import reads it only through fromDita.
 */
export function flanked(pieces) {
  const out = pieces.filter((p) => p !== '');
  // Each piece's references, by where their character starts in the piece as it was given: the pieces are
  // never rewritten while read, and each one that holds a reference is built once, at the end.
  const refs = new Map();
  const refAt = (j, at) => refs.get(j)?.has(at) === true;
  // The code point before `end` or at `at` in out[j], a reference as the punctuation the reader takes it for.
  const charBefore = (j, end) => {
    const c = pointBefore(out[j], end);
    return c && refAt(j, end - c.length) ? ';' : c;
  };
  const charAt = (j, at) => (refAt(j, at) ? '&' : pointAt(out[j], at));
  // Meetings of pieces to read again: a reference written at a piece's edge, beside a run there.
  const again = [];
  const swap = (j, at, c) => {
    if (!refs.has(j)) refs.set(j, new Map());
    refs.get(j).set(at, c);
  };
  // A reference is punctuation to the reader, so a run it now touches may no longer flank: an opener with a
  // word before it, a closer with a word after it. Each walk writes that word as a reference too, run by run
  // away from the first; one that reaches a piece's edge reads that meeting again. Each step takes one word
  // character, so the walks end, and a run crossed is read once per walk. A run is * or ~, never a word
  // character, so no reference is ever inside one.
  const leftOf = (j, at) => {
    for (;;) {
      const r = runStart(out[j], at);
      if (r === at) return;
      if (r === 0) return void again.push(j);
      const c = charBefore(j, r);
      if (kind(c) !== 'word' || !referable(c)) return;
      swap(j, r - c.length, c);
      at = r - c.length;
    }
  };
  const rightOf = (j, at) => {
    for (;;) {
      const s = out[j];
      const e = runEnd(s, at);
      if (e === at) return;
      if (e === s.length) return void again.push(j + 1);
      const c = charAt(j, e);
      if (kind(c) !== 'word' || !referable(c)) return;
      swap(j, e, c);
      at = e + c.length;
    }
  };
  /** Writes the code point c at `at` in out[j] as a reference, and the words beyond the runs it touches. */
  const refer = (j, at, c) => {
    swap(j, at, c);
    rightOf(j, at + c.length);
    leftOf(j, at);
  };
  const meet = (i) => {
    if (i < 1 || i >= out.length) return;
    const a = out[i - 1];
    const b = out[i];
    const shut = a.length - runStart(a, a.length);
    const open = runEnd(b, 0);
    if (!shut && !open) return;
    // The characters on each side of the run, or of both runs where they are one: what Markdown reads.
    const before = charBefore(i - 1, a.length - shut);
    const after = charAt(i, open);
    if (shut && open) {
      // A * run against a ~ run: each is punctuation beside the other, so both flank. One run, as **x** then
      // *y* make ***: it must both close and open, so a word beside punctuation goes.
      if (a[a.length - 1] !== b[0]) return;
      if (kind(before) === 'word' && kind(after) === 'punct' && referable(before)) refer(i - 1, a.length - shut - before.length, before);
      else if (kind(before) === 'punct' && kind(after) === 'word' && referable(after)) refer(i, open, after);
      return;
    }
    // A closer after punctuation, a word next: the word goes. An opener before punctuation, a word before it: that word goes.
    if (shut && kind(before) === 'punct' && kind(after) === 'word' && referable(after)) refer(i, 0, after);
    if (open && kind(after) === 'punct' && kind(before) === 'word' && referable(before)) refer(i - 1, a.length - before.length, before);
  };
  for (let i = 1; i < out.length; i++) meet(i);
  while (again.length) meet(again.pop());
  // Each piece with references built once: its characters walked in order, a reference where one starts.
  for (const [j, at] of refs) {
    const s = out[j];
    const parts = [];
    let from = 0;
    for (let k = 0; k < s.length; k++) {
      const c = at.get(k);
      if (c === undefined) continue;
      parts.push(s.slice(from, k), charRef(c));
      from = k + c.length;
      k = from - 1;
    }
    parts.push(s.slice(from));
    out[j] = parts.join('');
  }
  return out.join('');
}
const isEl = (n) => typeof n !== 'string';
// `md` with one space before or after where the words it frames, `s`, start or end with one.
const edged = (s, md) => `${/^\s/.test(s) ? ' ' : ''}${md}${/\s/.test(s.slice(-1)) ? ' ' : ''}`;
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
// Its words, a space between elements: a table's cells must not run together.
const spaced = (n) => (typeof n === 'string' ? n : n.kids.map(spaced).join(' '));
const kid = (n, name) => n.kids.find((k) => isEl(k) && k.name === name);
const add = (to, from) => {
  for (const x of from) to.push(x);
};
// The longest run `re` matches in `s`, no spread into a call (the arrays come from the document).
const longest = (s, re) => (s.match(re) ?? []).reduce((m, run) => Math.max(m, run.length), 0);
const holdsBlock = (n) => n.kids.some((k) => isEl(k) && BLOCKS.has(k.name));
const idOf = (n) => (/^[^\s{}]+$/.test(n.attrs.get('id') ?? '') ? ` {#${n.attrs.get('id')}}` : '');
const altOf = (n) => esc(squash(n.attrs.get('alt') ?? textOf(kid(n, 'alt') ?? { kids: [] })));
const codeSpan = (s) => {
  const t = squash(s);
  const ticks = '`'.repeat(longest(t, /`+/g) + 1);
  return t && `${ticks}${/^`|`$/.test(t) ? ` ${t} ` : t}${ticks}`;
};
// A < > or white space in an address is written as its percent escape (a space as %20), the same address:
// the Markdown the tree is written as holds an address in <...>, which none of them may break.
const encoded = (url) => url.replace(/[<>\s]/g, (c) => encodeURIComponent(c));
// A link's address: #topic/id (toDita's) as #id; a path with no scheme (file.dita#id) as ./file.dita#id; else safeUrl's.
function address(href) {
  const h = href.trim();
  if (!h || (h.startsWith('#') && /[<>\s]/.test(h))) return null;
  if (h.startsWith('#')) return h.length > 1 ? `#${h.slice(1).split('/').at(-1)}` : null;
  const url = barePath(h) ? `./${h}` : safeUrl(h);
  return url && encoded(url);
}
// An image's address: a web one safeImageUrl keeps, or a relative path inside the folder; never read.
function picture(href) {
  const kept = safeImageUrl(href.trim().replace(/^(?:\.\/)+/, ''));
  const url = kept && encoded(kept);
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return barePath(url) && !/(?:^|[/\\])\.\.(?:[/\\]|$)/.test(url) ? `./${url}` : null;
}

/**
 * The DITA file's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules above, or
 * { doc: null, notices: [], failure: { kind, message } } when its root is not topic, concept, task or
 * reference. `limits` are readMarkdown's, or its meter; the parse and the read draw on the one meter. Never throws.
 */
export function fromDita(text, limits) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(s, meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a DITA topic: its root element is ${rootSaid(file.root)}, not topic, concept, task or reference` : 'not a DITA topic: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'dita', message } };
  }
  const notices = [];
  const kept = new Set();
  const keep = (n) => {
    if (kept.has(n.name)) return;
    kept.add(n.name);
    notices.push({ code: 'markup_kept_as_text', importer: 'dita', path: '/blocks', line: n.line, element: n.name, fix: `<${n.name}> has no block of its own; its words are kept` });
  };
  let refs = null;
  const ref = (n) => {
    const to = n.attrs.get('conref') ?? n.attrs.get('conkeyref') ?? (n.name === 'coderef' ? n.attrs.get('href') ?? '' : undefined);
    if (to === undefined) return;
    if (refs) refs.count++;
    else notices.push((refs = { code: 'dita_conref_kept', path: '/blocks', line: n.line, ref: to, count: 1, fix: 'a conref, conkeyref or coderef is never resolved or read; the element keeps only its own words' }));
  };
  const notes = [];
  const noteIds = new Map();

  // An element's children as one line of Markdown. Kids of one mark side by side, as <codeph>ab</codeph><codeph>cd</codeph>
  // or <b>ab</b><uicontrol>cd</uicontrol>, are one run: written apart they touch as `ab``cd` or **ab****cd**, and Markdown
  // reads those markers as words. Each kid is read once, so a run costs what its kids do at each depth.
  const runOf = (k) => (typeof k === 'string' ? '' : BOLD.has(k.name) ? '**' : ITALIC.has(k.name) ? '*' : k.name === 'line-through' ? '~~' : CODE.has(k.name) ? '`' : '');
  const wordsOf = (kids) => {
    const out = [];
    for (let i = 0; i < kids.length; ) {
      const k = kids[i];
      const run = runOf(k);
      let j = i + 1;
      while (run && j < kids.length && runOf(kids[j]) === run) j++;
      if (j - i === 1) out.push(typeof k === 'string' ? esc(k) : mark(k));
      else {
        // The run's kids are joined before any is written, so marks inside it run on too: <i><codeph>a</codeph></i>
        // <i><codeph>b</codeph></i> is *`ab`*, not *`a``b`*. A new array: the tree's own kids are never changed.
        const all = [];
        for (let x = i; x < j; x++) {
          ref(kids[x]);
          add(all, kids[x].kids);
        }
        const s = run === '`' ? all.map(textOf).join('') : wordsOf(all);
        const said = squash(s);
        out.push(edged(s, run === '`' ? codeSpan(s) : said && `${run}${said}${run}`));
      }
      i = j;
    }
    return flanked(out);
  };
  const inline = (n) => wordsOf(n.kids);
  function mark(n) {
    ref(n);
    if (SKIP.has(n.name)) return '';
    // Its words framed by `by` (inline(n) read once: a second read would double each level's work, and its
    // footnotes). A space the element starts or ends with stays outside the frame: <b>hello </b>world keeps its gap.
    const wrap = (by, end = by) => {
      const s = inline(n);
      const said = squash(s);
      return edged(s, said && `${by}${said}${end}`);
    };
    if (BOLD.has(n.name)) return wrap('**');
    if (ITALIC.has(n.name)) return wrap('*');
    if (n.name === 'line-through') return wrap('~~');
    if (CODE.has(n.name)) {
      const s = textOf(n);
      return edged(s, codeSpan(s));
    }
    if (n.name === 'q') return wrap('“', '”');
    if (n.name === 'menucascade') return n.kids.filter(isEl).map(mark).join(' > ');
    if (n.name === 'fn') {
      // A note's text is taken as written, never read as markdown: its words plain, not escaped.
      notes.push(squash(textOf(n)));
      if (n.attrs.get('id')) noteIds.set(n.attrs.get('id'), notes.length);
      return `[^${notes.length}]`;
    }
    if (n.name === 'xref' || n.name === 'link') {
      const href = n.attrs.get('href') ?? '';
      const note = n.attrs.get('type') === 'fn' && noteIds.get(href.split(/[#/]/).at(-1));
      if (note) return `[^${note}]`;
      const s = inline(n.name === 'link' ? kid(n, 'linktext') ?? { kids: [] } : n);
      const said = squash(s);
      const url = address(href);
      return edged(s, url ? `[${said || esc(href.trim())}](<${url}>)` : said);
    }
    if (n.name === 'image') return altOf(n);
    const block = BLOCKS.has(n.name) || CELLS.has(n.name);
    if (!block && !WORDS.has(n.name)) keep(n);
    return block ? ` ${inline(n)} ` : inline(n);
  }

  // A block is { lines: [{ md, at, stop? }], list }; blocks are written with a blank line between.
  const para = (md, at) => (squash(md) ? [{ lines: [{ md: squash(md), at }] }] : []);
  const join = (blocks) => blocks.flatMap((b, k) => (k ? [{ md: '', at: b.lines[0]?.at ?? 1 }, ...b.lines] : b.lines));
  const indent = (lines, first, pad) => lines.map((l, k) => ({ ...l, md: k ? (l.md ? pad + l.md : '') : first + l.md }));
  const titled = (n, out) => {
    const title = kid(n, 'title');
    return [...(title ? para(`**${squash(inline(title))}**`, n.line) : []), ...out];
  };

  function blocks(kids, level) {
    const out = [];
    let run = [];
    let at = 1;
    const flush = () => {
      add(out, para(wordsOf(run), at));
      run = [];
    };
    for (const n of kids) {
      if (typeof n === 'string' || (WORDS.has(n.name) && !holdsBlock(n)) || SKIP.has(n.name) || (!BLOCKS.has(n.name) && !holdsBlock(n))) {
        if (!run.length) at = n.line ?? at;
        run.push(n);
        continue;
      }
      flush();
      const b = block(n, level);
      // Two lists in a row would read as one: the second takes the other marker.
      if (b[0]?.list && out.at(-1)?.list && /^(?:\d+\.|-)/.test(out.at(-1).lines[0].md)) b[0].lines[0].md = b[0].lines[0].md.replace(/^(\d+)\.|^-/, (m, d) => (d ? `${d})` : '*'));
      add(out, b);
    }
    flush();
    return out;
  }

  function block(n, level) {
    ref(n);
    if (SECTIONS.has(n.name)) {
      const title = kid(n, 'title');
      const head = title ? squash(inline(title)) : '';
      const heading = head ? [{ lines: [{ md: `${'#'.repeat(Math.min(level, 6))} ${head}${idOf(n)}`, at: n.line }] }] : [];
      return [...heading, ...blocks(n.kids, level + 1)];
    }
    if (BODIES.has(n.name)) return blocks(n.kids, level);
    if (PARAS.has(n.name)) {
      const h = /^h([1-6])$/.exec(n.attrs.get('outputclass') ?? '');
      const head = h && !holdsBlock(n) ? squash(inline(n)).replace(/^\*\*(.*)\*\*$/, '$1') : '';
      return head ? [{ lines: [{ md: `${'#'.repeat(Number(h[1]))} ${head}${idOf(n)}`, at: n.line }] }] : blocks(n.kids, level);
    }
    if (LISTS.has(n.name)) {
      const ordered = ORDERED.has(n.name);
      const boxes = n.attrs.get('outputclass') === 'checklist';
      let num = 1;
      const lines = n.kids.filter((k) => isEl(k) && k.name !== 'title').flatMap((item) => {
        const box = boxes ? (item.attrs.get('outputclass') === 'checked' ? '[x] ' : '[ ] ') : '';
        const marker = ordered ? `${num++}. ` : `- ${box}`;
        const term = item.name === 'dlentry' ? squash(item.kids.filter((k) => isEl(k) && k.name === 'dt').map(inline).join(', ')) : '';
        const own = item.name === 'link' ? para(mark(item), item.line) : blocks(item.kids.filter((k) => !isEl(k) || k.name !== 'dt'), 0);
        const body = join([...(term ? para(`**${term}**`, item.line) : []), ...own]);
        return body.length ? indent(body, marker, ' '.repeat(ordered ? marker.length : 2)) : [{ md: marker.trim(), at: item.line }];
      });
      return titled(n, lines.length ? [{ lines, list: true }] : []);
    }
    if (n.name === 'simpletable' || n.name === 'table' || n.name === 'choicetable') {
      const head = [];
      const body = [];
      const rows = (e, into) => {
        for (const k of e.kids) {
          if (!isEl(k)) continue;
          if (ROWS.has(k.name)) (k.name === 'sthead' || k.name === 'chhead' ? head : into).push(k.kids.filter((c) => isEl(c) && CELLS.has(c.name)).map((c) => squash(inline(c)).replace(/(?<!\\)\|/g, '\\|')));
          else if (k.name === 'thead') rows(k, head);
          else if (['tgroup', 'tbody', 'tfoot'].includes(k.name)) rows(k, body);
        }
      };
      rows(n, body);
      const all = [...head, ...body];
      const width = all.reduce((m, r) => Math.max(m, r.length), 1);
      // The grid is charged whole, every cell a short row pads to: past the budget the table is its words.
      const before = meter.mark();
      if (!meter.spend(width * all.length * CELL_WORK)) {
        meter.undo(before);
        const words = squash(spaced(n));
        return words ? [{ lines: [{ md: esc(words), at: n.line, stop: true }] }] : [];
      }
      const row = (r) => `| ${Array.from({ length: width }, (_, k) => r[k] ?? '').join(' | ')} |`;
      const [first, ...rest] = all;
      const lines = first ? [first, null, ...rest].map((r) => ({ md: r ? row(r) : `|${' --- |'.repeat(width)}`, at: n.line })) : [];
      return titled(n, lines.length ? [{ lines }] : []);
    }
    if (CODEBLOCKS.has(n.name)) {
      const code = textOf(n).replace(/\r\n?/g, '\n').replace(/^[ \t]*\n/, '').trimEnd();
      const fence = '`'.repeat(Math.max(3, longest(code, /`+/g) + 1));
      const lang = /^language-([\w+#.-]{1,32})$/.exec(n.attrs.get('outputclass') ?? '')?.[1] ?? '';
      for (const k of n.kids) if (isEl(k)) ref(k);
      return code ? [{ lines: [fence + lang, ...code.split('\n'), fence].map((md, k) => ({ md, at: n.line + Math.max(0, k - 1) })) }] : [];
    }
    if (n.name === 'note') {
      const title = kid(n, 'title');
      const inner = join(blocks(n.kids, 0));
      const colons = ':'.repeat(inner.reduce((m, l) => Math.max(m, (/^\s*(:{3,})/.exec(l.md)?.[1].length ?? 0) + 1), 3));
      const head = title ? squash(textOf(title)) : '';
      const tone = TONES[(n.attrs.get('type') ?? '').toLowerCase()] ?? 'info';
      return [{ lines: [{ md: `${colons}${tone}${head && !/^[[{]/.test(head) ? ` ${head}` : ''}`, at: n.line }, ...inner, { md: colons, at: n.line }] }];
    }
    if (n.name === 'image') {
      const href = n.attrs.get('href') ?? '';
      const alt = altOf(n);
      const src = picture(href);
      if (src) return para(`![${alt}](<${src}>)`, n.line);
      if (href.trim()) notices.push({ code: 'dita_image_dropped', path: '/blocks', line: n.line, fix: 'an image is kept only as a web address or a relative one inside the folder, never fetched or read; its words are kept' });
      return para(alt, n.line);
    }
    if (n.name === 'fig') {
      const [title, desc] = [kid(n, 'title'), kid(n, 'desc')];
      return [...blocks(n.kids, level), ...(desc ? para(inline(desc), desc.line) : []), ...(title ? para(`*${squash(inline(title))}*`, n.line) : [])];
    }
    if (n.name === 'lq') {
      // toDita writes a quote's cite as a last <p> holding only a <cite> of plain words: after the quote's words
      // it is the `— cite` line readMarkdown reads as the quote's cite (docbook-import's <attribution> too). A
      // quote of only a cite, a cite holding markup (a fn, an xref), or a <p> with words after it in the quote
      // reads as any other <p>.
      const last = n.kids.findLast((k) => isEl(k) || k.trim());
      const marks = last?.name === 'p' ? last.kids.filter(isEl) : [];
      const plain = marks.length === 1 && marks[0].name === 'cite' && !marks[0].kids.some(isEl);
      const by = plain && last.kids.every((k) => isEl(k) || !k.trim()) ? marks[0] : null;
      const said = blocks(by ? n.kids.filter((k) => k !== last) : n.kids, 0);
      if (by && !said.length) add(said, blocks([last], 0));
      else if (by) {
        ref(last);
        ref(by);
        const cite = squash(inline(by));
        if (cite) add(said, para(`— ${cite}`, by.line));
      }
      const inner = join(said);
      return inner.length ? [{ lines: inner.map((l) => ({ ...l, md: l.md ? `> ${l.md}` : '>' })) }] : [];
    }
    keep(n);
    return blocks(n.kids, level);
  }

  const root = file.top.kids.find(isEl);
  const out = join(blocks(root.kids, 2));
  if (notes.length) {
    const at = out.at(-1)?.at ?? 1;
    add(out, [{ md: '', at }, ...notes.map((t, k) => ({ md: `[^${k + 1}]: ${t || '-'}`, at }))]);
  }
  const stop = out.findIndex((l) => l.stop);
  if (stop !== -1) meter.stop = Math.min(meter.stop, stop);
  if (file.deep) notices.push({ code: 'nesting_flattened', importer: 'dita', path: '/blocks', line: file.deep, fix: "elements nested past the limit are read as their parent's; every word is kept" });
  if (file.entities) notices.push({ code: 'dita_entity_kept', path: '/blocks', line: file.entities, fix: 'an entity other than the five XML ones is kept as written, never expanded; the DOCTYPE is never read' });
  if (file.cut?.words) {
    if (out.length) out.push({ md: '', at: file.cut.line });
    meter.stop = Math.min(meter.stop, out.length);
    out.push({ md: esc(file.cut.words), at: file.cut.line });
  }
  const read = readMarkdown(out.map((o) => o.md).join('\n'), meter);
  const back = (n) => (typeof n.line === 'number' && out[n.line - 1] ? { ...n, line: out[n.line - 1].at } : n);
  const title = squash(textOf(kid(root, 'title') ?? { kids: [] }));
  const prolog = kid(root, 'prolog');
  const all = (n, name) => (n ? n.kids.filter((k) => isEl(k) && k.name === name) : []);
  const names = all(prolog, 'author').map((a) => squash(textOf(a))).filter(Boolean);
  const dates = prolog && kid(prolog, 'critdates');
  const created = squash((dates && kid(dates, 'created')?.attrs.get('date')) ?? '');
  const revised = squash(all(dates, 'revised').at(-1)?.attrs.get('modified') ?? '');
  const lang = squash(root.attrs.get('xml:lang') ?? '');
  const meta = { ...(lang ? { lang } : {}), ...(names.length ? { author: names.length === 1 ? names[0] : names } : {}), ...(created ? { date: created } : {}), ...(revised ? { modified: revised } : {}) };
  // toDita writes the doc's first words (firstWords) as a <shortdesc> ahead of its body. A plain shortdesc
  // ahead of every other block, holding just those words of the blocks read after it, is that summary: it
  // reads as no paragraph of its own, so a doc reads back with its first paragraph once. A shortdesc of other
  // words, or holding markup, is a paragraph; one with any attribute (an id, an outputclass hN that makes it
  // a heading), which toDita never writes, is read as the block it names.
  let { blocks: body, notices: said } = read;
  const lead = root.kids.find((k) => (isEl(k) ? !SKIP.has(k.name) : k.trim() !== ''));
  if (lead !== undefined && isEl(lead) && lead.name === 'shortdesc' && lead.attrs.size === 0 && !lead.kids.some(isEl) && body.length > 1 && body[0].type === 'paragraph' && !said.some((n) => /^\/blocks\/0(?:\/|$)/.test(n.path ?? ''))) {
    const words = squash(textOf(lead));
    if (words !== '' && firstWords(body.slice(1)) === words) {
      body = body.slice(1);
      said = said.map((n) => (typeof n.path === 'string' && /^\/blocks\/\d/.test(n.path) ? { ...n, path: n.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${k - 1}`) } : n));
    }
  }
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: body });
  return { doc, notices: [...notices, ...said.map(back)] };
}
