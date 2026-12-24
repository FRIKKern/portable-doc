// SPDX-License-Identifier: Apache-2.0
// fromDocBook: a DocBook 5 article, book, chapter or section as a doc.
//   <info><title>, author, pubdate      the doc's title, meta.author and meta.date
//   section, chapter, sectN, appendix  a heading by its depth (h2 first), its xml:id the heading's id
//   para, simpara, formalpara           a paragraph; emphasis (role="strong" bold, role="strikethrough" struck
//                                       through, role="underline" its words, never italic), literal and kin as code
//   link xlink:href, link/xref linkend  a link, or a #link to the id in the doc
//   itemizedlist, orderedlist           a list (startingnumber kept), variablelist a list of terms;
//                                       role="checklist" a checklist, a listitem role="checked" ticked;
//                                       an item with no words first (an empty <para/>) keeps its box
//   table, informaltable                a table, thead's row its head (else the first row)
//   programlisting, screen              code, its language kept
//   note, tip, warning, caution,        a callout with its title
//   important
//   figure, mediaobject, imagedata      an image, fileref kept as a relative address (never read);
//                                       a figure's title a caption line under it
//   footnote                            a marker, and its words in the one footnote block
// Any other element keeps its words, one markup_kept_as_text notice per element name. A small XML
// reader gives the tree: a DOCTYPE is skipped whole and never read, and only the five XML entities and
// character references are decoded, so an entity a DOCTYPE declares (internal or external) is never
// expanded or fetched: it stays as written, one notice. Each step (a tag and the text before it) is
// charged on the import's meter (import-work.js) by its bytes times its depth, so a deep or huge file
// is cut where the work passes the budget: the rest of its words are one paragraph, with the meter's
// notice. Past LIMIT levels an element's children are its parent's, one notice. The tree is written as
// Markdown and read with readMarkdown on the same meter. Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, meterFor } from './import-work.js';
import { barePath } from './util.js';

const LIMIT = 32;
const ROOTS = new Set(['article', 'book', 'chapter', 'section']);
const SECTIONS = new Set(['article', 'book', 'part', 'chapter', 'appendix', 'preface', 'section', 'sect1', 'sect2', 'sect3', 'sect4', 'sect5', 'simplesect', 'colophon', 'dedication', 'acknowledgements']);
const INFOS = ['info', 'articleinfo', 'bookinfo', 'chapterinfo', 'sectioninfo'];
const INFO = new Set([...INFOS, 'title', 'subtitle', 'titleabbrev']);
const CALLOUTS = new Set(['note', 'tip', 'warning', 'caution', 'important']);
const CODE = new Set(['literal', 'code', 'filename', 'command', 'option', 'varname', 'userinput', 'computeroutput', 'classname', 'function', 'parameter', 'envar', 'constant', 'property', 'tag', 'markup', 'systemitem', 'type', 'methodname']);
const WORDS = new Set(['phrase', 'firstterm', 'glossterm', 'citetitle', 'acronym', 'abbrev', 'wordasword', 'foreignphrase', 'application', 'productname', 'guilabel', 'guimenu', 'guimenuitem', 'guibutton', 'keycap', 'keycombo', 'personname', 'firstname', 'surname', 'honorific', 'orgname', 'email', 'replaceable', 'superscript', 'subscript', 'trademark', 'citation', 'olink', 'anchor', 'emphasis', 'quote', 'link', 'xref', 'ulink', 'footnote', 'footnoteref', 'inlinemediaobject', 'term']);
const SKIP = new Set(['indexterm', 'remark', 'alt', 'textobject', ...INFOS]);
// Block elements read in a cell or a footnote as their words.
const BLOCKISH = new Set(['para', 'simpara', 'formalpara', 'itemizedlist', 'orderedlist', 'listitem', 'variablelist', 'varlistentry', 'blockquote', 'programlisting', 'screen', 'literallayout', 'mediaobject', 'imageobject', 'imagedata', 'title', 'entry', 'td', 'th', ...CALLOUTS]);
// The elements read as blocks; any other is read as words, or as its blocks when it holds one of these.
const BLOCKS = new Set([...SECTIONS, ...INFO, ...CALLOUTS, 'para', 'simpara', 'formalpara', 'itemizedlist', 'orderedlist', 'variablelist', 'table', 'informaltable', 'programlisting', 'screen', 'literallayout', 'synopsis', 'figure', 'informalfigure', 'mediaobject', 'screenshot', 'blockquote', 'epigraph']);
const ENTITY = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(lt|gt|amp|quot|apos)|([A-Za-z_][\w.-]{0,63}));/gi;
const XML = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const PUNCT = /[!-/:-@[-`{-~]/g;
// Markdown sets a box only before words, and drops an item with none: a checklist item with no words
// first is written as its box and this noncharacter, which is taken off once read. It is used only when
// the file holds none (as written or as a character reference), so no text of the file is ever taken.
const HOLD = '\uffff';
const HOLD_REF = /&#(?:0*65535|x0*ffff);/i;

// XML's whitespace is space, tab, CR and LF only: a no-break space (U+00A0) or any other Unicode space is a
// character of the text, kept as written, never collapsed or trimmed as JavaScript's \s and trim() would.
const squash = (s) => s.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '');
// Markdown trims every Unicode space at a line's edge, so a no-break space (or other non-XML space) at the
// edge of words bound for a Markdown line is written as its character reference, which is read back as
// that character. Each edge is walked once from its end, never rescanned.
const UNI = /[^\S \t\r\n]/;
const ref = (c) => `&#${c.codePointAt(0)};`;
function edgeRefs(s) {
  let a = 0;
  while (a < s.length && UNI.test(s[a])) a++;
  if (a === s.length) return Array.from(s, ref).join('');
  let b = s.length;
  while (b > a && UNI.test(s[b - 1])) b--;
  return Array.from(s.slice(0, a), ref).join('') + s.slice(a, b) + Array.from(s.slice(b), ref).join('');
}
// Words for a Markdown line: squashed, a Unicode space at either edge kept as a reference. A footnote's text is
// read as written, never as Markdown, so its edges are trimmed instead (Markdown would not read the note).
const mdWords = (s) => edgeRefs(squash(s));
// Words opening or closing on a code point that is not a letter, digit or mark: ** or * beside it need not flank.
const EDGE_START = /^[^\p{L}\p{N}\p{M}]/u;
const EDGE_END = /[^\p{L}\p{N}\p{M}]$/u;
const strong = (n) => /^(?:strong|bold)$/i.test(n.attrs.get('role') ?? '');
// toDocBook writes a strike as role="strikethrough" and an underline as role="underline": neither is italic.
const struck = (n) => /^(?:strikethrough|strike|line-through)$/i.test(n.attrs.get('role') ?? '');
const underlined = (n) => /^underline$/i.test(n.attrs.get('role') ?? '');
const esc = (s) => s.replace(PUNCT, '\\$&');
const newlines = (s, from, to) => {
  let n = 0;
  for (let k = from; k < to; k++) if (s.charCodeAt(k) === 10) n++;
  return n;
};

// Roots that tell the author which kind of file it is.
const USUAL_ROOTS = new Set('html svg rss feed opml article book library chapter section topic concept task reference map project urlset sitemapindex tei teicorpus mediawiki worksheet workbook plist configuration settings'.split(' '));
/** The root element of a file that is not of the kind asked for, in a sentence: by its name when that is a usual one. */
export const rootSaid = (name) => (USUAL_ROOTS.has(name.toLowerCase()) ? `<${name}>` : 'another');

// The file as { root, top, cut, deep, entities, doctype }: elements { name, as, attrs, kids, line }, text as
// strings; `cut` the source line and words where the meter ran out; `deep` the first line past LIMIT.
// A first element not in `roots` ends the read. fromDita reads its files with this too.
export function xmlTree(s, meter, roots = ROOTS) {
  const top = { name: '#doc', kids: [], line: 1 };
  const stack = [{ name: '#doc', kids: top.kids }];
  const out = { root: null, top, cut: null, deep: 0, entities: 0, doctype: 0 };
  const decode = (t) =>
    t.replace(ENTITY, (ref, dec, hex, xml, other) => {
      if (other) {
        out.entities ||= line;
        return ref;
      }
      if (xml) return XML[xml.toLowerCase()] ?? ref;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : '�';
    });
  let i = 0;
  let line = 1;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    let end = stop;
    if (lt !== -1) {
      const close = s.startsWith('<![CDATA[', lt) ? ']]>' : s.startsWith('<!--', lt) ? '-->' : s.startsWith('<?', lt) ? '?>' : '';
      if (close) {
        const at = s.indexOf(close, lt + 1);
        end = at === -1 ? s.length : at + close.length;
      } else {
        // A tag ends at its first > outside quotes (a DOCTYPE's internal subset, in [ ], too); one never closed runs to the end.
        let j = lt + 1;
        const doctype = /^<!DOCTYPE/i.test(s.slice(lt, lt + 9));
        for (let q = '', sub = false; j < s.length && (q || sub || s[j] !== '>'); j++) {
          if (q) q = s[j] === q ? '' : q;
          else if (s[j] === '"' || s[j] === "'") q = s[j];
          else if (doctype && (s[j] === '[' || s[j] === ']')) sub = s[j] === '[';
        }
        end = Math.min(j + 1, s.length);
      }
    }
    // The step's work: its bytes, once for each element it sits in and once at the top.
    const mark = meter.mark();
    if (!meter.spend(stack.length * (end - i + 2))) {
      meter.undo(mark);
      const words = squash(decode(s.slice(i).replace(/<[^<>]*>/g, ' ')));
      out.cut = { line: line + newlines(s, i, i + Math.max(0, s.slice(i).search(/\S/))), words };
      break;
    }
    const here = stack.at(-1);
    if (stop > i && out.root) here.kids.push(decode(s.slice(i, stop)));
    line += newlines(s, i, stop);
    i = end;
    if (lt === -1) break;
    const tag = s.slice(lt, end);
    const at = line;
    line += newlines(s, lt, end);
    if (tag.startsWith('<![CDATA[')) {
      if (out.root) here.kids.push(tag.slice(9, tag.endsWith(']]>') ? -3 : undefined));
      continue;
    }
    if (/^<!DOCTYPE/i.test(tag)) out.doctype ||= at;
    NAME.lastIndex = 0;
    const m = NAME.exec(tag);
    if (!m) continue; // <?xml?>, <!DOCTYPE>, a comment or a stray <
    const name = m[2].replace(/^.*:/, '').toLowerCase();
    if (m[1]) {
      const k = stack.findLastIndex((e) => e.name === name);
      if (k > 0) stack.length = k;
      continue;
    }
    if (!out.root) {
      out.root = name;
      if (!roots.has(name)) break;
    }
    const attrs = new Map([...tag.slice(NAME.lastIndex).matchAll(ATTR)].map((a) => [a[1].toLowerCase(), squash(decode(a[2] ?? a[3] ?? ''))]));
    const node = { name, as: m[2].replace(/^.*:/, ''), attrs, kids: [], line: at }; // `as`: its name as written
    here.kids.push(node);
    const deep = stack.length > LIMIT;
    if (deep && !out.deep) out.deep = at;
    if (!/\/\s*>$/.test(tag)) stack.push({ name, kids: deep ? here.kids : node.kids });
  }
  return out;
}

const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const kid = (n, names) => n.kids.find((k) => typeof k !== 'string' && [].concat(names).includes(k.name));
// The longest run `re` matches in `s`, no spread into a call (the arrays come from the document).
const longest = (s, re) => (s.match(re) ?? []).reduce((m, run) => Math.max(m, run.length), 0);
const add = (to, from) => {
  for (const x of from) to.push(x);
};
const titleOf = (n) => kid(n, 'title') ?? (kid(n, INFOS) ? kid(kid(n, INFOS), 'title') : undefined);
const holdsBlock = (n) => n.kids.some((k) => typeof k !== 'string' && BLOCKS.has(k.name));
const codeSpan = (s) => {
  const t = squash(s);
  if (!t) return '';
  const ticks = '`'.repeat(longest(t, /`+/g) + 1);
  return `${ticks}${/^`|`$/.test(t) ? ` ${t} ` : t}${ticks}`;
};

// Each HOLD taken off the doc, in one pass over it (a stack, never a deep call): a checklist item's
// first text loses it and the white space after it, an item left with no words has empty content.
function unhold(blocks) {
  const stack = [blocks];
  while (stack.length) {
    const v = stack.pop();
    if (v.type === 'list' && v.task === true && Array.isArray(v.items)) {
      for (const it of v.items) {
        const first = Array.isArray(it?.content) ? it.content[0] : undefined;
        if (first?.type !== 'text' || typeof first.value !== 'string' || !first.value.startsWith(HOLD)) continue;
        const rest = first.value.slice(HOLD.length).trimStart();
        if (rest) it.content[0] = { ...first, value: rest };
        else it.content.shift();
      }
    }
    if (v.type === 'text' && typeof v.value === 'string' && v.value.includes(HOLD)) v.value = v.value.replaceAll(HOLD, '');
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (x && typeof x === 'object') stack.push(x);
  }
}

/**
 * The DocBook text's file as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules
 * above, or { doc: null, notices: [], failure: { kind, message } } when its root is not article, book,
 * chapter or section. `limits` are readMarkdown's; the parse and the read draw on the import's one
 * meter. Never throws.
 */
export function fromDocBook(text, limits) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(s, meter);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a DocBook file: its root element is ${rootSaid(file.root)}, not article, book, chapter or section` : 'not a DocBook file: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'docbook', message } };
  }
  const notices = [];
  const holdable = !s.includes(HOLD) && !HOLD_REF.test(s);
  let held = false;
  const kept = new Set();
  const keep = (n) => {
    if (kept.has(n.name)) return;
    kept.add(n.name);
    notices.push({ code: 'markup_kept_as_text', importer: 'docbook', path: '/blocks', line: n.line, element: n.name, fix: `<${n.name}> has no block of its own; its words are kept` });
  };
  const notes = [];
  // A footnote's number, given at the first marker that names it: its own place, or a footnoteref before it.
  const noteNumber = new Map();
  const numberOf = (n) => {
    if (!noteNumber.has(n)) noteNumber.set(n, notes.push(squash(textOf(n))));
    return noteNumber.get(n);
  };
  // The footnotes by xml:id, found the first time a footnoteref asks.
  let noteIds = null;
  const noteById = (id) => {
    if (!noteIds) {
      noteIds = new Map();
      const walk = (e) => {
        for (const k of e.kids) {
          if (typeof k === 'string') continue;
          const at = k.name === 'footnote' ? (k.attrs.get('xml:id') ?? k.attrs.get('id')) : undefined;
          if (at && !noteIds.has(at)) noteIds.set(at, k);
          walk(k);
        }
      };
      walk(file.top);
    }
    return noteIds.get(id);
  };

  // An element's children as one line of Markdown. Kids of one mark side by side, as <emphasis>a</emphasis><emphasis>b</emphasis>,
  // are one run: written apart they touch as *a**b* or `a``b`, and Markdown reads those markers as words.
  // A strike is written <del>, which Markdown reads as a strike wherever it stands: ~~ beside punctuation and a
  // letter (a~~!~~b) is no strike. An underline, and a strike inside a strike, add nothing Markdown can say, so
  // they are their kids, read in their parent's row: `a` then an underlined `b` is one code run, and their
  // spaces stay. `striking` counts the strikes being written.
  let striking = 0;
  const STRIKE = '<del>';
  const see = (k) => typeof k !== 'string' && k.name === 'emphasis' && !strong(k) && (underlined(k) || (struck(k) && striking > 0));
  const flat = (kids, out = []) => {
    for (const k of kids) {
      if (see(k)) flat(k.kids, out);
      else out.push(k);
    }
    return out;
  };
  // A strike's words, its edge spaces kept outside it: a<del> b </del>c is a b c, with b struck.
  const strike = (kids) => {
    striking++;
    const raw = wordsOf(kids);
    striking--;
    const said = squash(raw);
    const lead = /^[ \t\r\n]/.test(raw) ? ' ' : '';
    if (!said) return lead;
    return `${lead}<del>${said}</del>${/[ \t\r\n]$/.test(raw) ? ' ' : ''}`;
  };
  // A bold or italic whose words open or close on punctuation is written <strong> or <em>: ** or * between a letter
  // and punctuation (x**<del>a</del>**, a**/**b) is no mark, as ~~ beside punctuation is none. Tags pair wherever
  // they stand, nested in any order. Only the first and last code points are looked at, so a word is read once.
  const TAGS = { '**': 'strong', '*': 'em' };
  const wrap = (run, said) => (EDGE_START.test(said) || EDGE_END.test(said) ? `<${TAGS[run]}>${said}</${TAGS[run]}>` : `${run}${said}${run}`);
  // A bold or italic's words, its edge spaces kept outside it: a<emphasis> / </emphasis>b is a / b, with / marked.
  // Only the first and last characters are looked at, so a mark's words are not scanned again.
  const SPACE = /[ \t\r\n]/;
  const edged = (run, raw) => {
    const said = squash(raw);
    const lead = raw && SPACE.test(raw[0]) ? ' ' : '';
    if (!said) return lead;
    return `${lead}${wrap(run, said)}${SPACE.test(raw.at(-1)) ? ' ' : ''}`;
  };
  // Inline code's or a link's words, their edge spaces kept beside them, as a bold's are: a<literal> b </literal>c
  // and a<link> b </link>c are a b c. Only the first and last characters are looked at.
  const beside = (raw, write) => {
    const said = write(raw);
    const lead = raw && SPACE.test(raw[0]) ? ' ' : '';
    if (!said) return lead;
    return `${lead}${said}${SPACE.test(raw.at(-1)) ? ' ' : ''}`;
  };
  const emphasisRun = (k) => (strong(k) ? '**' : struck(k) ? STRIKE : '*');
  const runOf = (k) => (typeof k === 'string' ? '' : k.name === 'emphasis' ? emphasisRun(k) : CODE.has(k.name) ? '`' : '');
  const wordsOf = (given) => {
    const kids = flat(given);
    const out = [];
    for (let i = 0; i < kids.length; ) {
      const k = kids[i];
      const run = runOf(k);
      let j = i + 1;
      while (run && j < kids.length && runOf(kids[j]) === run) j++;
      if (j - i === 1) out.push(typeof k === 'string' ? esc(k) : mark(k));
      else if (run === '`') out.push(beside(kids.slice(i, j).map(textOf).join(''), codeSpan));
      else if (run === STRIKE) out.push(strike(kids.slice(i, j).flatMap((e) => e.kids)));
      else {
        // Their kids as one row, read once, so kids of one mark inside them join too: *`ab`*, not *`a``b`*.
        out.push(edged(run, wordsOf(kids.slice(i, j).flatMap((e) => e.kids))));
      }
      i = j;
    }
    return out.join('');
  };
  const inline = (n) => wordsOf(n.kids);
  function mark(n) {
    const words = () => squash(inline(n));
    const href = n.attrs.get('xlink:href') ?? n.attrs.get('url') ?? '';
    const end = n.attrs.get('linkend') ?? '';
    if (SKIP.has(n.name)) return '';
    if (n.name === 'emphasis') {
      // An underline, or a strike in a strike, read alone (a cell's only kid) is its words.
      if (see(n)) return inline(n);
      const run = emphasisRun(n);
      if (run === STRIKE) return strike(n.kids);
      return edged(run, inline(n)); // read once: a second read would double each level's work, and its footnotes
    }
    if (CODE.has(n.name)) return beside(textOf(n), codeSpan);
    if ((n.name === 'link' || n.name === 'ulink' || n.name === 'xref') && (href || end) && !/[<>\s]/.test(href || end)) {
      const raw = inline(n);
      return beside(raw, () => `[${squash(raw) || esc(href || end)}](<${href || `#${end}`}>)`);
    }
    if (n.name === 'quote') return `“${words()}”`;
    // A note's text is taken as written, never read as markdown: its words plain, not escaped.
    if (n.name === 'footnote') return `[^${numberOf(n)}]`;
    // A footnoteref is the marker of the footnote its linkend names, so a note marked twice keeps both markers.
    if (n.name === 'footnoteref') {
      const note = noteById(end);
      return note ? `[^${numberOf(note)}]` : '';
    }
    if (n.name === 'inlinemediaobject') return esc(squash(textOf(kid(n, ['textobject', 'alt']) ?? { kids: [] })));
    const block = BLOCKISH.has(n.name) || BLOCKS.has(n.name);
    if (!block && !WORDS.has(n.name)) keep(n);
    return block ? ` ${inline(n)} ` : inline(n);
  }

  // A block is { lines: [{ md, at }], list, para }; blocks are written with a blank line between.
  // Words that are only spaces, a no-break one too, are no paragraph: Markdown reads none, and drops a task item of
  // them with its list, so a checklist item of only those is written as its held box, as an empty one is.
  const para = (md, at) => (squash(md).trim() ? [{ lines: [{ md: mdWords(md), at }], para: true }] : []);
  const join = (blocks) => blocks.flatMap((b, k) => (k ? [{ md: '', at: b.lines[0]?.at ?? 1 }, ...b.lines] : b.lines));
  const indent = (lines, first, pad) => lines.map((l, k) => ({ md: k ? (l.md ? pad + l.md : '') : first + l.md, at: l.at }));

  function blocks(kids, level) {
    const out = [];
    let run = [];
    let at = 1;
    const flush = () => {
      add(out, para(wordsOf(run), at));
      run = [];
    };
    for (const n of kids) {
      if (typeof n === 'string' || WORDS.has(n.name) || CODE.has(n.name) || SKIP.has(n.name) || (!BLOCKS.has(n.name) && !holdsBlock(n))) {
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
    if (INFO.has(n.name)) return []; // a title is read by the element it names
    if (SECTIONS.has(n.name)) {
      const title = titleOf(n);
      const id = n.attrs.get('xml:id') ?? n.attrs.get('id') ?? '';
      const head = title ? mdWords(inline(title)) : '';
      const heading = head ? [{ lines: [{ md: `${'#'.repeat(Math.min(level, 6))} ${head}${/^[^\s{}]+$/.test(id) ? ` {#${id}}` : ''}`, at: n.line }] }] : [];
      return [...heading, ...blocks(n.kids, level + 1)];
    }
    if (n.name === 'para' || n.name === 'simpara' || n.name === 'formalpara') {
      const title = kid(n, 'title');
      return [...(title ? para(wrap('**', squash(inline(title))), n.line) : []), ...blocks(n.kids, level)];
    }
    if (n.name === 'itemizedlist' || n.name === 'orderedlist' || n.name === 'variablelist') {
      const ordered = n.name === 'orderedlist';
      // A checklist, as toDocBook writes one: each listitem's role="checked" its [x], any other its [ ].
      const checklist = n.name === 'itemizedlist' && /^checklist$/i.test(n.attrs.get('role') ?? '');
      let num = Math.min(Number(/^\d{1,9}$/.exec(n.attrs.get('startingnumber') ?? '')?.[0] ?? 1), 999_999_999);
      const items = n.kids.filter((k) => typeof k !== 'string' && (k.name === 'listitem' || k.name === 'varlistentry'));
      const lines = items.flatMap((item) => {
        const marker = ordered ? `${num++}. ` : '- ';
        const term = item.name === 'varlistentry' ? squash(item.kids.filter((k) => k.name === 'term').map(inline).join(', ')) : '';
        const read = item.name === 'varlistentry' ? [...(term ? para(wrap('**', term), item.line) : []), ...blocks(kid(item, ['listitem'])?.kids ?? [], 0)] : blocks(item.kids, 0);
        const box = checklist ? (/^checked$/i.test(item.attrs.get('role') ?? '') ? '[x] ' : '[ ] ') : '';
        const body = join(read);
        const pad = ' '.repeat(marker.length);
        if (box && read[0]?.para) return indent(body, marker + box, pad);
        if (box && holdable) {
          // No words first (an empty <para/>, code, a list): the box on a line of its own, held by HOLD.
          held = true;
          return [{ md: marker + box + HOLD, at: item.line }, ...(body.length ? [{ md: '', at: item.line }, ...indent(body, pad, pad)] : [])];
        }
        return body.length ? indent(body, marker, pad) : [{ md: marker.trim(), at: item.line }];
      });
      const title = kid(n, 'title');
      return [...(title ? para(wrap('**', squash(inline(title))), n.line) : []), ...(lines.length ? [{ lines, list: true }] : [])];
    }
    if (n.name === 'table' || n.name === 'informaltable') {
      const head = [];
      const body = [];
      // Every | in a cell is escaped, one already escaped too: a GFM row takes one \ off each \| before
      // the cell is read, so a code span's own \| (grep a\|b) keeps its \, and escaped text reads as it did.
      const cell = (c) => mdWords(inline(c)).replace(/\|/g, '\\|');
      const rows = (e, into) => {
        for (const k of e.kids) {
          if (typeof k === 'string') continue;
          if (k.name === 'row' || k.name === 'tr') into.push(k.kids.filter((c) => typeof c !== 'string' && ['entry', 'td', 'th'].includes(c.name)).map(cell));
          else if (k.name === 'thead') rows(k, head);
          else if (['tgroup', 'tbody', 'tfoot'].includes(k.name)) rows(k, body);
        }
      };
      rows(n, body);
      const all = [...head, ...body];
      meter.spend(all.reduce((sum, r) => sum + r.length, 0) * CELL_WORK);
      const width = all.reduce((m, r) => Math.max(m, r.length), 1);
      const row = (r) => `| ${Array.from({ length: width }, (_, k) => r[k] ?? '').join(' | ')} |`;
      const [first, ...rest] = all;
      const title = kid(n, 'title') ?? kid(n, 'caption');
      const lines = first ? [first, null, ...rest].map((r) => ({ md: r ? row(r) : `|${' --- |'.repeat(width)}`, at: n.line })) : [];
      return [...(title ? para(wrap('**', squash(inline(title))), n.line) : []), ...(lines.length ? [{ lines }] : [])];
    }
    if (n.name === 'programlisting' || n.name === 'screen' || n.name === 'literallayout' || n.name === 'synopsis') {
      // trimEnd, not /\s+$/: the two drop the same characters, but the regex tries again from every space of a
      // run inside the code and scans to its end, a square in the run's length.
      const code = textOf(n).replace(/\r\n?/g, '\n').replace(/^[ \t]*\n/, '').trimEnd();
      const fence = '`'.repeat(Math.max(3, longest(code, /`+/g) + 1));
      const lang = /^[\w+#.-]{1,32}$/.test(n.attrs.get('language') ?? '') ? n.attrs.get('language') : '';
      const lines = [fence + lang, ...code.split('\n'), fence].map((md, k) => ({ md, at: n.line + Math.max(0, k - 1) }));
      return [{ lines }];
    }
    if (CALLOUTS.has(n.name)) {
      const title = titleOf(n);
      const inner = join(blocks(n.kids, 0));
      const colons = ':'.repeat(inner.reduce((m, l) => Math.max(m, (/^\s*(:{3,})/.exec(l.md)?.[1].length ?? 0) + 1), 3));
      const head = title ? squash(textOf(title)) : '';
      const lines = [{ md: `${colons}${n.name}${head ? (/^[[{]/.test(head) ? '' : ` ${head}`) : ''}`, at: n.line }, ...inner, { md: colons, at: n.line }];
      return [{ lines }];
    }
    if (n.name === 'figure' || n.name === 'informalfigure' || n.name === 'mediaobject' || n.name === 'screenshot') {
      const title = titleOf(n);
      const pics = [];
      const find = (e) => e.kids.forEach((k) => typeof k !== 'string' && (k.name === 'imagedata' ? pics.push(k) : find(k)));
      find(n);
      const alts = [];
      const seek = (e) => e.kids.forEach((k) => typeof k !== 'string' && k.name !== 'title' && (k.name === 'alt' || k.name === 'textobject' ? alts.push(k) : seek(k)));
      seek(n);
      const alt = esc(squash(textOf(alts[0] ?? title ?? { kids: [] })));
      const out = [];
      for (const p of pics) {
        const ref = (p.attrs.get('fileref') ?? '').replace(/^(?:\.\/)+/, '');
        if (barePath(ref) && !/[<>]/.test(ref) && !/(?:^|\/)\.\.(?:\/|$)/.test(ref)) add(out, para(`![${alt}](<./${ref}>)`, p.line));
        else {
          notices.push({ code: 'docbook_image_dropped', path: '/blocks', line: p.line, fix: 'a fileref is kept only as a relative address inside the folder, never fetched or read; its words are kept' });
          add(out, para(alt, p.line));
        }
      }
      if (title && pics.length) add(out, para(wrap('*', squash(inline(title))), n.line));
      return out.length ? out : para(alt, n.line);
    }
    if (n.name === 'blockquote' || n.name === 'epigraph') {
      const by = kid(n, 'attribution');
      const inner = join([...blocks(n.kids.filter((k) => k !== by), 0), ...(by ? para(`— ${squash(inline(by))}`, by.line) : [])]);
      return inner.length ? [{ lines: inner.map((l) => ({ md: l.md ? `> ${l.md}` : '>', at: l.at })) }] : [];
    }
    keep(n);
    return blocks(n.kids, level);
  }

  const root = file.top.kids.find((k) => typeof k !== 'string');
  const out = join(blocks(root.kids, 2));
  if (notes.length) {
    const at = out.at(-1)?.at ?? 1;
    add(out, [{ md: '', at }, ...notes.map((t, k) => ({ md: `[^${k + 1}]: ${t.trim() || '-'}`, at }))]);
  }
  if (file.deep) notices.push({ code: 'nesting_flattened', importer: 'docbook', path: '/blocks', line: file.deep, fix: `elements nested past ${LIMIT} levels are read as their parent's; every word is kept` });
  if (file.doctype) notices.push({ code: 'docbook_doctype_ignored', path: '/blocks', line: file.doctype, fix: 'the DOCTYPE is never read: no entity it declares is expanded and nothing it names is fetched' });
  if (file.entities) notices.push({ code: 'docbook_entity_kept', path: '/blocks', line: file.entities, fix: 'an entity other than the five XML ones is kept as written, never expanded' });
  if (file.cut?.words) {
    if (out.length) out.push({ md: '', at: file.cut.line });
    meter.stop = out.length;
    out.push({ md: esc(file.cut.words), at: file.cut.line });
  }
  const read = readMarkdown(out.map((o) => o.md).join('\n'), meter);
  if (held) unhold(read.blocks);
  const back = (n) => (typeof n.line === 'number' && out[n.line - 1] ? { ...n, line: out[n.line - 1].at } : n);
  const info = kid(root, INFOS);
  const title = squash(textOf(titleOf(root) ?? { kids: [] }));
  const authors = (info?.kids ?? []).flatMap((k) => (typeof k === 'string' ? [] : k.name === 'authorgroup' ? k.kids.filter((a) => typeof a !== 'string' && a.name === 'author') : k.name === 'author' ? [k] : []));
  const names = authors.map((a) => squash(textOf(kid(a, ['personname', 'orgname']) ?? a))).filter(Boolean);
  const date = squash(textOf((info && kid(info, ['pubdate', 'date'])) ?? { kids: [] }));
  const meta = { ...(names.length ? { author: names.length === 1 ? names[0] : names } : {}), ...(date ? { date } : {}) };
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { doc, notices: [...notices, ...read.notices.map(back)] };
}
