// SPDX-License-Identifier: Apache-2.0
// fromTexinfo: a Texinfo manual (.texi), the format GNU manuals are written in, as a doc. Read line by line:
//   @settitle (else @title), @author              the doc's title and meta.author
//   @chapter @section @subsection @subsubsection  headings 1 to 4, and their @unnumbered, @appendix and
//                                                 @heading forms; an @node's name is the next heading's id
//   @emph @strong @var @dfn @cite / @code @samp   em and strong marks / code; @@ @{ @} and @* their characters
//   @file @kbd @key @command @env @option
//   @uref{url, words} @url{url} @email{addr}      links, through safeUrl; never fetched
//   @xref @pxref @ref{node}                       a #link to that node's heading; a node no heading takes, or
//                                                 a node in another manual, is its words
//   @example @smallexample @lisp @verbatim        code blocks
//   @itemize @enumerate with @item                lists, nested; past MOST_LISTS an item of the last one
//   @table @ftable @vtable with @item @itemx      a two-column table: the terms, then what follows them
//   @quotation                                    a quote
// \input texinfo, @noindent, the index commands (@cindex, @findex, …), @c comments and setup lines are dropped, and so are
// @ignore, @tex, @iftex, @html, @menu, @copying and @direntry blocks. @include is never followed: one notice
// names the file. @macro definitions are left out and their calls keep their words, one notice for them all.
// Any other command keeps its words. Every line is charged to the import's work meter (import-work.js), times
// the blocks open around it plus one, and every inline run as it is read; where the work passes the budget the
// rest is one plain paragraph with the budget's notice. Braces are matched with one counter, never recursion.

import { budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const SECTION_NAMES = [
  ['chapter', 'unnumbered', 'appendix', 'majorheading', 'chapheading'],
  ['section', 'unnumberedsec', 'appendixsec', 'appendixsection', 'heading'],
  ['subsection', 'unnumberedsubsec', 'appendixsubsec', 'subheading'],
  ['subsubsection', 'unnumberedsubsubsec', 'appendixsubsubsec', 'subsubheading'],
];
const RANK = new Map(SECTION_NAMES.flatMap((names, i) => names.map((n) => [n, i + 1])));
const CODE = { example: '', smallexample: '', lisp: 'lisp', smalllisp: 'lisp', verbatim: '' };
const SKIP = new Set(['ignore', 'tex', 'iftex', 'html', 'ifdocbook', 'docbook', 'xml', 'iflatex', 'latex', 'menu', 'detailmenu', 'copying', 'direntry', 'macro', 'rmacro', 'titlepage']);
const DROP = new Set([
  'setfilename', 'subtitle', 'top', 'noindent', 'indent', 'cindex', 'findex', 'vindex', 'kindex', 'pindex', 'tindex', 'page', 'vskip', 'sp', 'need',
  'contents', 'shortcontents', 'summarycontents', 'insertcopying', 'printindex', 'set', 'clear', 'setchapternewpage', 'paragraphindent',
  'firstparagraphindent', 'exampleindent', 'documentencoding', 'documentlanguage', 'defindex', 'defcodeindex', 'synindex', 'syncodeindex',
  'headings', 'finalout', 'smallbook', 'afourpaper', 'dircategory', 'raisesections', 'lowersections', 'frenchspacing', 'novalidate',
  'setcontentsaftertitlepage', 'refill', 'everyheading', 'everyfooting', 'evenheading', 'oddheading', 'evenfooting', 'oddfooting', 'allowcodebreaks', 'kbdinputstyle',
]);
const MARK = { emph: 'em', i: 'em', var: 'em', dfn: 'em', cite: 'em', slanted: 'em', strong: 'strong', b: 'strong' };
const MONO = new Set(['code', 'samp', 'file', 'kbd', 'key', 't', 'command', 'env', 'option', 'verb', 'indicateurl']);
const ARGS = new Set(['uref', 'url', 'email', 'xref', 'pxref', 'ref', 'inforef', 'acronym', 'abbr', 'image']);
const GLYPH = {
  dots: '…', enddots: '...', TeX: 'TeX', LaTeX: 'LaTeX', copyright: '©', registeredsymbol: '®', bullet: '•', minus: '−', result: '⇒', expansion: '↦',
  equiv: '≡', print: '-|', error: 'error→', point: '∗', comma: ',', atchar: '@', lbracechar: '{', rbracechar: '}', backslashchar: '\\', hashchar: '#',
  arrow: '→', geq: '≥', leq: '≤', euro: '€', pounds: '£', textdegree: '°', exclamdown: '¡', questiondown: '¿', ss: 'ß', aa: 'å', AA: 'Å', ae: 'æ',
  AE: 'Æ', o: 'ø', O: 'Ø', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł', tie: ' ', today: '',
};
const CHAR = { '@': '@', '{': '{', '}': '}', '*': '\n', '.': '.', '!': '!', '?': '?', ':': '', '-': '', '/': '', ' ': ' ', '\t': ' ' };
const ACCENT = { "'": '́', '"': '̈', '`': '̀', '^': '̂', '~': '̃', '=': '̄' };
const NAME = /[A-Za-z]+/y;
const LINE = /^@([A-Za-z]+)(?![A-Za-z{])[ \t]*(.*)$/;
const END = /^[ \t]*@end[ \t]+([A-Za-z]+)[ \t]*$/;
// The most lists, tables and quotes built inside each other, and the most braces read as commands inside each
// other; past them a block is read as part of the one around it, and a brace keeps its words in the one outside.
const MOST_LISTS = 6;
const MOST_BRACES = 24;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n.type === 'text' ? text(n.value) : n);
  }
  return out;
}
function flat(nodes) {
  const out = merge(nodes);
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
const unlink = (nodes) => nodes.flatMap((n) => (n.type === 'link' ? n.children : [n]));
/** Every word a block holds, as one string. */
const wordsOf = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(wordsOf).join(' ') : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type' && k !== 'href' && k !== 'lang').map(([, v]) => wordsOf(v)).join(' ') : '');
const slug = (name) => name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'node';
const nodeKey = (name) => name.replace(/\s+/g, ' ').trim().toLowerCase();

// A line without its @c or @comment remark; @@c is no remark.
function uncomment(l) {
  for (let i = l.indexOf('@'); i !== -1 && i < l.length; i = l.indexOf('@', i + 1)) {
    if (l[i + 1] === '@' || l[i + 1] === '{' || l[i + 1] === '}') {
      i++;
      continue;
    }
    NAME.lastIndex = i + 1;
    const m = NAME.exec(l);
    if (m && (m[0] === 'c' || m[0] === 'comment') && /^(?:[ \t]|$)/.test(l.slice(i + 1 + m[0].length, i + 2 + m[0].length))) return l.slice(0, i);
  }
  return l;
}

/** A Texinfo manual as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTexinfo(texinfo, limits) {
  const meter = meterFor(limits);
  const all = (typeof texinfo === 'string' ? texinfo : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const doc = { kind: 'doc', blocks: [], level: 0 };
  doc.sink = doc;
  const stack = [doc];
  const notices = [];
  const refs = [];
  const ids = new Map();
  const used = new Map();
  const taken = new Set();
  const authors = [];
  let title;
  let fallbackTitle;
  let pending = null;
  let macros = null;
  let line = 1;
  const top = () => stack.at(-1);

  // Inline nodes of `s`: commands with braces kept on a stack of their own, one pass.
  function inline(s) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    const root = { name: null, args: [[]] };
    const open = [root];
    let extra = 0;
    let buf = '';
    const into = () => open.at(-1).args.at(-1);
    const flush = () => {
      if (buf) into().push(text(buf));
      buf = '';
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '@') {
        const n = s[i + 1];
        if (n !== undefined && Object.hasOwn(CHAR, n)) {
          buf += CHAR[n];
          i++;
        } else if (n !== undefined && Object.hasOwn(ACCENT, n) && s[i + 2] !== '{' && s[i + 2] !== undefined) {
          buf += `${s[i + 2]}${ACCENT[n]}`.normalize('NFC');
          i += 2;
        } else {
          NAME.lastIndex = i + 1;
          const m = Object.hasOwn(ACCENT, n ?? '') ? [n] : NAME.exec(s);
          if (!m) {
            buf += '@';
            continue;
          }
          const name = m[0];
          const after = i + 1 + name.length;
          if (s[after] === '{') {
            flush();
            if (open.length > MOST_BRACES) extra++;
            else open.push({ name, args: [[]] });
            i = after;
          } else {
            if (Object.hasOwn(GLYPH, name)) buf += GLYPH[name];
            i = after - 1;
          }
        }
      } else if (c === '{') {
        flush();
        if (open.length > MOST_BRACES) extra++;
        else open.push({ name: '', args: [[]] });
      } else if (c === '}') {
        if (extra) extra--;
        else if (open.length === 1) buf += '}';
        else {
          flush();
          const f = open.pop();
          for (const node of build(f)) into().push(node);
        }
      } else if (c === ',' && open.length > 1 && ARGS.has(open.at(-1).name)) {
        flush();
        open.at(-1).args.push([]);
      } else buf += c;
    }
    flush();
    // A command left open is its words as written.
    while (open.length > 1) {
      const f = open.pop();
      const to = into();
      to.push(text(f.name === '' ? '{' : `@${f.name}{`));
      f.args.forEach((arg, k) => {
        if (k) to.push(text(','));
        for (const node of arg) to.push(node);
      });
    }
    return merge(root.args[0]);
  }

  // A closed command's nodes.
  function build({ name, args }) {
    const kids = flat(args[0]);
    const arg = (k) => plain(args[k] ?? []).trim();
    if (name === '') return args[0];
    if (Object.hasOwn(ACCENT, name)) return [text(`${plain(kids)}${ACCENT[name]}`.normalize('NFC'))];
    if (Object.hasOwn(MARK, name)) return kids.length ? [{ type: MARK[name], children: kids }] : [];
    if (MONO.has(name)) return plain(kids) ? [{ type: 'code', value: plain(kids) }] : [];
    if (Object.hasOwn(GLYPH, name)) return [text(GLYPH[name])];
    if (name === 'anchor') return [];
    if (name === 'uref' || name === 'url' || name === 'email') {
      const target = arg(0);
      const words = flat(unlink(args[2]?.length ? args[2] : args[1] ?? []));
      const href = safeUrl(name === 'email' ? `mailto:${target}` : target);
      const shown = words.length ? words : [text(target)];
      return href && target ? [{ type: 'link', href, children: shown }] : shown;
    }
    if (name === 'xref' || name === 'pxref' || name === 'ref') {
      const node = arg(0);
      const words = arg(2) || arg(1) || node;
      const lead = name === 'xref' ? [text('See ')] : name === 'pxref' ? [text('see ')] : [];
      if (!node || arg(3) || arg(4)) return [...lead, text(words)];
      const link = { type: 'link', href: '#', children: [text(words)] };
      refs.push({ node, link });
      return [...lead, link];
    }
    if (ARGS.has(name)) return flat(args[0]);
    // @footnote, @w, @r, @sc, a macro call and any other: the words it holds.
    return args.flatMap((a, k) => (k ? [text(', '), ...a] : a));
  }

  // A block into the sink a frame gives: a list item, a table row's second cell, a quote or the doc.
  function asInline(b) {
    if (b.type === 'code') return [{ type: 'code', value: b.value }];
    return b.content ?? [text(wordsOf(b))];
  }
  function add(sink, b) {
    if (sink.kind === 'doc') sink.blocks.push(b);
    else if (sink.kind === 'list') {
      sink.item ??= { content: null, children: [] };
      if (b.type === 'paragraph' && sink.item.content === null && !sink.item.children.length) sink.item.content = b.content;
      else sink.item.children.push(b);
    } else {
      const to = sink.kind === 'table' ? (sink.row ??= { term: [], desc: [] }).desc : sink.nodes;
      if (to.length) to.push(text(' '));
      for (const n of asInline(b)) to.push(n);
    }
  }

  let para = [];
  function flushPara() {
    if (!para.length) return;
    const content = flat(inline(para.join(' ')));
    para = [];
    if (content.length) add(top().sink, { type: 'paragraph', content });
  }
  function finishItem(list) {
    if (!list.item) return;
    const { content, children } = list.item;
    list.block.items.push(children.length ? { content: content ?? [], children } : content ?? []);
    list.item = null;
  }
  function finishRow(table) {
    if (table.row) table.rows.push([flat(table.row.term), flat(table.row.desc)]);
    table.row = null;
  }
  function close() {
    const f = stack.pop();
    if (f.kind === 'list') {
      finishItem(f);
      if (f.block.items.length) add(top().sink, f.block);
    } else if (f.kind === 'table') {
      finishRow(f);
      if (f.rows.length) add(top().sink, { type: 'table', rows: f.rows });
    } else if (f.kind === 'quote') {
      const content = flat(f.nodes);
      if (content.length) add(top().sink, { type: 'blockquote', content });
    }
  }
  function push(name, frame) {
    const level = top().sink.level + 1;
    if (level > MOST_LISTS) stack.push({ kind: 'pass', name, sink: top().sink });
    else {
      frame.name = name;
      frame.level = level;
      frame.sink = frame;
      stack.push(frame);
    }
  }

  let code = null;
  let skip = null;
  function flushCode() {
    const lines = code.verbatim ? code.lines : code.lines.map((l) => plain(inline(uncomment(l))));
    let from = 0;
    let to = lines.length;
    while (to > from && lines[to - 1].trim() === '') to--;
    while (from < to && lines[from].trim() === '') from++;
    if (to > from) add(top().sink, { type: 'code', value: lines.slice(from, to).join('\n'), ...(code.lang ? { lang: code.lang } : {}) });
    code = null;
  }
  const notice = (n) => notices.push({ importer: 'texinfo', path: `/blocks/${doc.blocks.length}`, line, ...n });

  let cut = null;
  for (let k = 0; k < all.length; k++) {
    line = k + 1;
    if (!meter.spend((stack.length + 1) * (all[k].length + 2))) {
      flushPara();
      if (code) flushCode();
      while (stack.length > 1) close();
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) doc.blocks.push({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, doc.blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const raw = all[k];
    if (code) {
      if (END.exec(raw)?.[1] === code.name) flushCode();
      else code.lines.push(raw);
      continue;
    }
    if (skip) {
      const end = END.exec(raw)?.[1];
      const m = LINE.exec(raw.trimStart());
      if (end === skip.name) skip.count--;
      else if (m?.[1] === skip.name) skip.count++;
      else if (skip.name === 'titlepage' && (m?.[1] === 'author' || m?.[1] === 'title') && m[2].trim()) {
        if (m[1] === 'author') authors.push(plain(inline(m[2])).trim());
        else fallbackTitle ??= plain(inline(m[2])).trim();
      }
      if (skip.count === 0) skip = null;
      continue;
    }
    // The first line TeX reads: \input texinfo.
    if (k === 0 && /^\\input[ \t]+texinfo/.test(raw)) continue;
    const l = uncomment(raw);
    const m = LINE.exec(l.trimStart());
    if (!m) {
      if (l.trim() === '') flushPara();
      else para.push(l.trim());
      continue;
    }
    const [, name, rest] = m;
    if (name === 'bye') break;
    if (name === 'c' || name === 'comment' || DROP.has(name)) continue;
    if (name === 'end') {
      flushPara();
      if (top().name === rest.trim()) close();
      continue;
    }
    if (name === 'settitle') title ??= plain(inline(rest)).trim();
    else if (name === 'title') fallbackTitle ??= plain(inline(rest)).trim();
    else if (name === 'author') {
      if (rest.trim()) authors.push(plain(inline(rest)).trim());
    } else if (name === 'node') {
      flushPara();
      const node = rest.split(',')[0].trim();
      pending = node ? node : null;
    } else if (name === 'include') {
      notice({ code: 'include_not_followed', fix: `@include ${rest.trim()} is not read: import that file on its own, or paste it in` });
    } else if (RANK.has(name)) {
      flushPara();
      const content = flat(unlink(inline(rest)));
      if (!content.length) continue;
      const heading = { type: 'heading', level: RANK.get(name), content };
      if (pending) {
        // Two nodes of one slug: the second is -2, then -3, past any id another node already has.
        const base = slug(pending);
        let n = used.get(base) ?? 0;
        let id = base;
        if (n || taken.has(id)) do id = `${base}-${++n + 1}`; while (taken.has(id));
        used.set(base, n + 1);
        taken.add(id);
        heading.id = id;
        if (!ids.has(nodeKey(pending))) ids.set(nodeKey(pending), id);
        pending = null;
      }
      add(top().sink, heading);
    } else if (Object.hasOwn(CODE, name)) {
      flushPara();
      code = { name, lang: CODE[name], verbatim: name === 'verbatim', lines: [] };
    } else if (SKIP.has(name)) {
      flushPara();
      if (name === 'macro' || name === 'rmacro') {
        if (macros) macros.count++;
        else notices.push((macros = { code: 'markup_kept_as_text', importer: 'texinfo', path: `/blocks/${doc.blocks.length}`, line, kind: 'macro', count: 1, fix: '@macro definitions are not expanded: each call keeps the words it is given' }));
      }
      skip = { name, count: 1 };
    } else if (name === 'itemize' || name === 'enumerate') {
      flushPara();
      const start = name === 'enumerate' && /^\d+$/.test(rest.trim()) ? Number(rest.trim()) : 1;
      push(name, { kind: 'list', item: null, block: { type: 'list', ordered: name === 'enumerate', items: [], ...(start > 1 && start <= 1e9 ? { start } : {}) } });
    } else if (name === 'table' || name === 'ftable' || name === 'vtable') {
      flushPara();
      const wrap = /^@([A-Za-z]+)/.exec(rest.trim())?.[1];
      push(name, { kind: 'table', rows: [], row: null, wrap: wrap && wrap !== 'asis' ? wrap : null });
    } else if (name === 'quotation' || name === 'smallquotation') {
      flushPara();
      push(name, { kind: 'quote', nodes: rest.trim() ? [text(`${rest.trim()}: `)] : [] });
    } else if ((name === 'item' || name === 'itemx') && top().sink.kind === 'list') {
      flushPara();
      finishItem(top().sink);
      top().sink.item = { content: null, children: [] };
      if (rest.trim()) para.push(rest.trim());
    } else if ((name === 'item' || name === 'itemx') && top().sink.kind === 'table') {
      flushPara();
      const t = top().sink;
      const term = flat(inline(t.wrap ? `@${t.wrap}{${rest}}` : rest));
      if (name === 'item' || !t.row) {
        finishRow(t);
        t.row = { term, desc: [] };
      } else t.row.term.push(text(', '), ...term);
    } else if (rest.trim()) para.push(rest.trim());
  }
  if (!cut) {
    flushPara();
    if (code) flushCode();
    while (stack.length > 1) close();
  }

  // A cross reference links to its node's heading; to a node no heading took it is its words.
  for (const { node, link } of refs) {
    const id = ids.get(nodeKey(node));
    if (id) link.href = `#${id}`;
    else {
      const value = plain(link.children);
      delete link.href;
      delete link.children;
      Object.assign(link, text(value));
    }
  }
  const name = title || fallbackTitle;
  const meta = authors.filter(Boolean);
  const out = importMeta({ ...(name ? { title: name } : {}), ...(meta.length ? { meta: { author: meta.length === 1 ? meta[0] : meta } } : {}), blocks: doc.blocks });
  if (cut) notices.push(cut);
  return { doc: out, notices };
}
