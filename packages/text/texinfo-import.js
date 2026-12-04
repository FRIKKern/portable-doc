// SPDX-License-Identifier: Apache-2.0
// fromTexinfo: a Texinfo manual (.texi), the format GNU manuals are written in, as a doc. Read line by line:
//   @settitle, @title, @author                 the doc's title and meta.author
//   @chapter @section @subsection @subsubsection (and their @unnumbered and @appendix forms, @top,
//   @heading ...)                                headings 1 to 4; the @node before one gives it its id
//   @emph @var @i, @strong @b, @code @samp @kbd @file @t   em, strong and code marks
//   @uref{url, words} @url{url} @email{addr}   links, through safeUrl; never fetched
//   @xref @pxref @ref{node, words}             a #link to that node's heading (its words, where no heading has it)
//   @example @smallexample @lisp @verbatim     code blocks
//   @itemize @enumerate with @item             lists, nested up to MOST_OPEN; deeper ones read one level up
//   @table @ftable @vtable with @item @itemx   a two-column table: the term and its words
//   @quotation                                 a quote
//   @@ @{ @} @* and bare {groups}              their characters, a line break, the words
// @noindent, @cindex, @findex and other line commands are dropped; @menu, @ignore, @tex, @copying and the like
// are skipped. @include is never followed (a notice names the file); @macro definitions are not expanded (one
// notice). Every line is charged to the import's work meter (import-work.js) before it is read, every inline run
// as it is read, every table row before it is built; where the work passes the budget the rest is one plain
// paragraph with the budget's notice.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { importMeta } from './import-meta.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const COMMAND = /^[ \t]*@([a-zA-Z]+)(?![a-zA-Z{])[ \t]*(.*)$/;
const NAME = /[a-zA-Z]+/y;
// The most lists, tables and quotes open at once; one opened deeper is read one level up.
const MOST_OPEN = 8;
// The most marks inside marks; deeper markup keeps its words as written.
const MOST_MARKS = 64;
const HEADINGS = {
  top: 1, chapter: 1, unnumbered: 1, appendix: 1, chapheading: 1, majorheading: 1, centerchap: 1,
  section: 2, unnumberedsec: 2, appendixsec: 2, appendixsection: 2, heading: 2,
  subsection: 3, unnumberedsubsec: 3, appendixsubsec: 3, subheading: 3,
  subsubsection: 4, unnumberedsubsubsec: 4, appendixsubsubsec: 4, subsubheading: 4,
};
const CODE = new Set(['example', 'smallexample', 'lisp', 'smalllisp', 'verbatim']);
const SKIP = new Set(['ignore', 'menu', 'detailmenu', 'direntry', 'tex', 'iftex', 'html', 'latex', 'docbook', 'xml', 'copying', 'documentdescription', 'macro', 'rmacro']);
const OPENS = { itemize: 'list', enumerate: 'list', table: 'table', ftable: 'table', vtable: 'table', quotation: 'quote', smallquotation: 'quote' };
const EM = new Set(['emph', 'i', 'var', 'dfn', 'cite', 'slanted']);
const STRONG = new Set(['strong', 'b']);
const MONO = new Set(['code', 'samp', 'kbd', 'file', 't', 'command', 'env', 'option', 'key', 'indicateurl']);
const SYMBOLS = { dots: '\u2026', enddots: '\u2026', copyright: '\u00A9', registeredsymbol: '\u00AE', TeX: 'TeX', LaTeX: 'LaTeX', minus: '\u2212', result: '\u21D2', expansion: '\u2192', equiv: '\u2261', bullet: '\u2022', tie: ' ', comma: ',', atchar: '@', lbracechar: '{', rbracechar: '}', backslashchar: '\\', hashchar: '#', euro: '\u20AC', pounds: '\u00A3' };
const DROP = new Set(['anchor', 'footnotestyle', 'today', 'image', 'refill', 'c', 'comment']);

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
function flat(nodes) {
  const out = merge(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
const slug = (s) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
// A command's arguments: `body` split at the commas outside its braces.
function args(body) {
  const out = [];
  let open = 0;
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '@') i++;
    else if (c === '{') open++;
    else if (c === '}') open--;
    else if (c === ',' && open === 0) {
      out.push(body.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(body.slice(from).trim());
  return out;
}
// A block's words where only inline nodes can stand (a table cell, a quote).
function inlineOf(b) {
  if (b.type === 'code') return [{ type: 'code', value: b.value }];
  if (b.type === 'list') return b.items.flatMap((item, i) => [text(i ? '; ' : ''), ...(Array.isArray(item) ? item : item.content)]);
  if (b.type === 'table') return b.rows.flatMap((row) => row.flatMap((cell) => [text(' '), ...cell]));
  return b.content ?? [];
}

/** A Texinfo manual as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromTexinfo(texinfo, limits) {
  const meter = meterFor(limits);
  const all = (typeof texinfo === 'string' ? texinfo : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const notices = [];
  const ids = new Set();
  const authors = [];
  const root = { kind: 'root', blocks: [] };
  const stack = [root];
  let title;
  let pend = '';
  let line = 1;
  let words = [];
  let deeper = 0;
  let macros = null;
  let flattened = false;
  let titlepage = false;
  const path = () => `/blocks/${root.blocks.length}`;

  // Inline nodes of `s`; each { a command opens is matched to its } once, before the scan.
  function inline(s, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MOST_MARKS) return s ? [text(s)] : [];
    const close = new Map();
    const open = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '@') i++;
      else if (s[i] === '{') open.push(i);
      else if (s[i] === '}' && open.length) close.set(open.pop(), i);
    }
    const groups = new Set();
    const out = [];
    let from = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{' && close.has(i)) {
        groups.add(close.get(i));
        i = put(i, i + 1, []);
      } else if (c === '}' && groups.has(i)) i = put(i, i + 1, []);
      else if (c === '@' && i + 1 < s.length) {
        const next = s[i + 1];
        NAME.lastIndex = i + 1;
        const name = NAME.exec(s)?.[0];
        if (!name) {
          i = put(i, i + 2, [text(next === '*' ? '\n' : ':-/'.includes(next) ? '' : next === '\t' ? ' ' : next)]);
          continue;
        }
        const brace = i + 1 + name.length;
        if (s[brace] !== '{' || !close.has(brace)) continue;
        const end = close.get(brace);
        const body = s.slice(brace + 1, end);
        i = put(i, end + 1, command(name, body, depth + 1));
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  function command(name, body, depth) {
    const inner = () => inline(body, depth);
    if (EM.has(name)) return [{ type: 'em', children: flat(inner()) }];
    if (STRONG.has(name)) return [{ type: 'strong', children: flat(inner()) }];
    if (MONO.has(name)) return [{ type: 'code', value: plain(inner()) }];
    if (name === 'verb') return [{ type: 'code', value: body.slice(1, -1) }];
    if (name in SYMBOLS) return [text(SYMBOLS[name])];
    if (DROP.has(name)) return [];
    if (name === 'uref' || name === 'url' || name === 'email') {
      const [to, label, shown] = args(body);
      const address = plain(inline(to, depth));
      const href = safeUrl(name === 'email' ? `mailto:${address}` : address);
      const kids = flat(inline(shown || label || address, depth));
      return href === null || !kids.length ? kids : [{ type: 'link', href, children: kids }];
    }
    if (name === 'xref' || name === 'pxref' || name === 'ref') {
      const [node, label, heading, file, manual] = args(body);
      const id = slug(plain(inline(node, depth)));
      const kids = flat(inline(label || heading || node, depth));
      const see = name === 'xref' ? [text('See ')] : name === 'pxref' ? [text('see ')] : [];
      return [...see, ...(file || manual || !id || !kids.length ? kids : [{ type: 'link', href: `#${id}`, children: kids }])];
    }
    if (name === 'footnote') return [text(' ('), ...inner(), text(')')];
    return inner();
  }

  const top = () => stack.at(-1);
  const item = (t) => t.item ?? (t.item = { content: [], children: [] });
  // A block into what is open: the doc, a list item's children, or a cell's or quote's words.
  function put(b) {
    const t = top();
    if (t.kind === 'root') t.blocks.push(b);
    else if (t.kind === 'list') item(t).children.push(b);
    else {
      const into = t.kind === 'quote' ? t.content : (t.row ?? (t.row = { term: [], body: [] })).body;
      into.push(text(into.length ? (t.kind === 'quote' ? '\n' : ' ') : ''), ...inlineOf(b));
    }
  }
  function flush() {
    const content = words.length ? flat(inline(words.join(' '))) : [];
    words = [];
    if (!content.length) return;
    const t = top();
    if (t.kind === 'list' && !item(t).content.length && !t.item.children.length) t.item.content = content;
    else put({ type: 'paragraph', content });
  }
  function endItem(t) {
    if (!t.item) return;
    t.block.items.push(t.item.children.length ? { content: t.item.content, children: t.item.children } : t.item.content);
    t.item = null;
  }
  function endRow(t) {
    if (!t.row) return;
    t.rows.push([flat(t.row.term), flat(t.row.body)]);
    t.row = null;
  }
  function closeTop() {
    flush();
    const t = stack.pop();
    if (t.kind === 'list') {
      endItem(t);
      if (t.block.items.length) put(t.block);
    } else if (t.kind === 'table') {
      endRow(t);
      if (t.rows.length) put({ type: 'table', rows: t.rows });
    } else if (t.content.length) {
      const content = flat(t.content);
      if (content.length) put({ type: 'blockquote', content });
    }
  }
  const closeAll = () => {
    while (stack.length > 1) closeTop();
    deeper = 0;
  };
  // A table's term in the mark its @table line names (@table @code).
  const marked = (mark, nodes) => (MONO.has(mark) ? [{ type: 'code', value: plain(nodes) }] : EM.has(mark) ? [{ type: 'em', children: nodes }] : STRONG.has(mark) ? [{ type: 'strong', children: nodes }] : nodes);

  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(all[charged].length + 2);
    return !meter.over;
  };
  // The line after `@end name` from k + 1, the same name opened inside counted; all.length when it never ends.
  function endOf(name, k, nests) {
    let open = 1;
    let c = k + 1;
    for (; c < all.length && pay(c); c++) {
      const m = COMMAND.exec(all[c]);
      if (!m) continue;
      if (m[1] === 'end' && m[2].trim() === name && --open === 0) return c;
      if (nests && m[1] === name) open++;
    }
    return c;
  }

  let cut = null;
  for (let k = 0; k < all.length; k++) {
    line = k + 1;
    if (!pay(k)) {
      closeAll();
      const rest = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (rest) root.blocks.push({ type: 'paragraph', content: [text(rest)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, root.blocks.length - 1)}`, line, all.length - k);
      break;
    }
    const l = all[k];
    const m = COMMAND.exec(l);
    if (!m) {
      if (titlepage || (k === 0 && l.startsWith('\\input'))) continue;
      if (BLANK.test(l)) flush();
      else words.push(l.trim());
      continue;
    }
    const [, name, rest] = m;
    if (titlepage && name !== 'end' && name !== 'title' && name !== 'author') continue;
    if (name === 'bye') break;
    if (name === 'settitle' || name === 'title') {
      if (name === 'settitle' || title === undefined) title = plain(inline(rest)).trim() || title;
    } else if (name === 'author') {
      const who = plain(inline(rest)).trim();
      if (who) authors.push(who);
    } else if (name === 'node') pend = slug(plain(inline(args(rest)[0])));
    else if (name in HEADINGS) {
      flush();
      closeAll();
      const content = flat(inline(rest));
      if (name === 'top') {
        if (title === undefined && content.length) title = plain(content);
      } else if (content.length) {
        const id = pend && !ids.has(pend) ? pend : '';
        if (id) ids.add(id);
        root.blocks.push({ type: 'heading', level: HEADINGS[name], content, ...(id ? { id } : {}) });
      }
      pend = '';
    } else if (name === 'titlepage') titlepage = true;
    else if (CODE.has(name)) {
      flush();
      const end = endOf(name, k, false);
      const raw = all.slice(k + 1, end);
      const lines = name === 'verbatim' ? raw : raw.filter((x) => !/^[ \t]*@(?:c|comment)(?![a-zA-Z])/.test(x)).map((x) => plain(inline(x)));
      put({ type: 'code', value: lines.join('\n'), ...(name.endsWith('lisp') ? { lang: 'lisp' } : {}) });
      k = meter.over ? end - 1 : end;
    } else if (SKIP.has(name)) {
      if (name === 'macro' || name === 'rmacro') {
        if (macros) macros.count++;
        else notices.push((macros = { code: 'markup_kept_as_text', importer: 'texinfo', path: path(), line, kind: 'macro', count: 1, fix: '@macro definitions are not expanded: a call keeps its words as written' }));
      }
      const end = endOf(name, k, true);
      k = meter.over ? end - 1 : end;
    } else if (name === 'include' || name === 'verbatiminclude') {
      notices.push({ code: 'include_not_followed', importer: 'texinfo', path: path(), line, file: rest.trim(), fix: `@${name} ${rest.trim()} is not read: import that file on its own, or paste it in` });
    } else if (name in OPENS) {
      flush();
      if (stack.length > MOST_OPEN) {
        deeper++;
        if (!flattened) notices.push({ code: 'nesting_flattened', importer: 'texinfo', path: path(), line, fix: `lists, tables and quotes nested past ${MOST_OPEN} are read one level up` });
        flattened = true;
        continue;
      }
      const kind = OPENS[name];
      const start = name === 'enumerate' && /^\d+$/.test(rest.trim()) ? Number(rest.trim()) : 1;
      if (kind === 'list') stack.push({ kind, name, block: { type: 'list', ordered: name === 'enumerate', ...(start !== 1 ? { start } : {}), items: [] }, item: null });
      else if (kind === 'table') stack.push({ kind, name, mark: /^@([a-zA-Z]+)/.exec(rest.trim())?.[1] ?? 'asis', rows: [], row: null });
      else stack.push({ kind, name, content: [] });
    } else if (name === 'end') {
      const what = rest.trim();
      if (what === 'titlepage') titlepage = false;
      else if (what in OPENS) {
        if (deeper > 0) deeper--;
        else if (stack.some((t) => t.name === what)) {
          while (top().name !== what) closeTop();
          closeTop();
        }
      }
    } else if (name === 'item' || name === 'itemx') {
      const t = top();
      flush();
      if (t.kind === 'list') {
        endItem(t);
        item(t);
        if (rest.trim()) words.push(rest.trim());
      } else if (t.kind === 'table') {
        const term = marked(t.mark, flat(inline(rest)));
        if (name === 'itemx' && t.row) t.row.term.push(text(', '), ...term);
        else {
          endRow(t);
          if (!meter.spend(2 * CELL_WORK)) continue;
          t.row = { term, body: [] };
        }
      } else if (rest.trim()) words.push(rest.trim());
    } else if (name === 'center' || name === 'exdent') {
      if (rest.trim()) words.push(rest.trim());
    } else if (name === 'sp' || name === 'page') flush();
  }
  closeAll();
  flush();

  // A #link to a node no heading took keeps its words.
  const unlink = (nodes) => nodes.flatMap((n) => (n.type === 'link' && n.href.startsWith('#') && !ids.has(n.href.slice(1)) ? unlink(n.children) : n.children ? [{ ...n, children: unlink(n.children) }] : [n]));
  const relink = (b) => {
    if (b.type === 'list') b.items = b.items.map((it) => (Array.isArray(it) ? unlink(it) : { content: unlink(it.content), children: it.children.map(relink) }));
    else if (b.type === 'table') b.rows = b.rows.map((row) => row.map(unlink));
    else if (Array.isArray(b.content)) b.content = merge(unlink(b.content));
    return b;
  };
  root.blocks.forEach(relink);
  if (!cut && meter.over) cut = budgetNotice(meter, `/blocks/${Math.max(0, root.blocks.length - 1)}`, line, 1);
  if (cut) notices.push(cut);
  const meta = authors.length ? { author: authors.length === 1 ? authors[0] : authors } : undefined;
  return { doc: importMeta({ ...(title ? { title } : {}), ...(meta ? { meta } : {}), blocks: root.blocks }), notices };
}
