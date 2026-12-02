// SPDX-License-Identifier: Apache-2.0
// An Org mode file (Emacs notes) as a PortableDoc doc, read line by line with no parser library:
// #+TITLE the doc's title and #+AUTHOR, #+DATE, #+LANGUAGE and #+FILETAGS its meta; * to ******
// headings; paragraphs; - + * and 1. lists nested by indent, [ ] [X] [-] making a checklist;
// #+BEGIN_SRC lang and #+BEGIN_EXAMPLE as code, #+BEGIN_QUOTE a quote, #+BEGIN_NOTE, WARNING and
// TIP callouts; | tables | with a |---+---| rule under the head row; ----- a divider; : lines as
// code. Inline: *bold*, /italic/, _underline_, +strike+, =verbatim= and ~code~, [[url][words]]
// and [[url]] links (file:other.org as ./other.org, so a folder import relinks it), bare http(s)
// addresses, and [fn:1] markers numbered as the [fn:1] definitions' one footnote block lists
// them. What it drops or keeps as text is one notice each: a heading's TODO keyword, priority
// and tags, a drawer (:PROPERTIES: … :END:), an #+INCLUDE and any other #+KEYWORD.

import { toneOf } from './admonition-import.js';
import { merge, text } from './from-markdown-inline.js';
import { safeUrl } from './util.js';

const HEADING = /^(\*+)(?:[ \t]+(.*?))?[ \t]*$/;
const KEYWORD = /^[ \t]*#\+([A-Za-z_]+):[ \t]*(.*?)[ \t]*$/;
const BEGIN = /^[ \t]*#\+begin_(\w+)(?:[ \t]+(.*?))?[ \t]*$/i;
const DRAWER = /^[ \t]*:([\w-]+):[ \t]*$/;
const DRAWER_END = /^[ \t]*:END:[ \t]*$/i;
const COMMENT = /^[ \t]*#(?:[ \t].*)?$/;
const RULE = /^[ \t]*-{5,}[ \t]*$/;
const TABLE = /^[ \t]*\|/;
const TABLE_RULE = /^[ \t]*\|-/;
const FIXED = /^[ \t]*:(?:[ \t](.*))?$/;
const ITEM = /^([ \t]*)([-+*]|\d+[.)])(?:[ \t]+(.*))?$/;
const CHECK = /^\[([ xX-])\](?:[ \t]+|$)/;
const FOOTDEF = /^\[fn:([^\]\s:]+)\][ \t]*(.*)$/;
const LINK = /\[\[((?:[^[\]\\]|\\.)+)\](?:\[([^\n]+?)\])?\]/y;
const FN = /\[fn:([^\]:\s]*)(?::([^\]]*))?\]/y;
const URL = /https?:\/\/[^\s<>[\]"']+/y;
const PRE = /[\s\-('"{]/;
const POST = /[\s\-.,;:!?')}"\\[\]]/;
const MARKS = { '*': 'strong', '/': 'em', _: 'underline', '+': 'strikethrough' };
const META = { AUTHOR: 'author', DATE: 'date', LANGUAGE: 'lang' };
const CALLOUTS = new Set(['NOTE', 'WARNING', 'TIP', 'IMPORTANT', 'CAUTION']);
// How deep marks and lists nest before the rest stays text, well within validate's depths.
const LIMIT = 24;

const blank = (line) => /^[ \t]*$/.test(line);
const endOf = (name) => new RegExp(`^[ \\t]*#\\+end_${name}[ \\t]*$`, 'i');

/** A line's indent in columns, a tab to the next stop of 8 as Emacs counts it. */
function indentOf(line) {
  let w = 0;
  for (const c of line) {
    if (c === ' ') w += 1;
    else if (c === '\t') w += 8 - (w % 8);
    else break;
  }
  return w;
}

/** A list item line as { indent, marker, rest }, else null; a * bullet only when indented, as at the margin it is a heading. */
function itemOf(line) {
  const m = ITEM.exec(line);
  if (!m || (m[2] === '*' && m[1] === '')) return null;
  return { indent: indentOf(line), marker: m[2], rest: (m[3] ?? '').replace(/^\[@\d+\][ \t]+/, '') };
}

// A line that starts something of its own, so a paragraph or an item's words end before it.
const opens = (line) => [HEADING, KEYWORD, BEGIN, DRAWER, RULE, TABLE, FIXED].some((re) => re.test(line)) || itemOf(line) !== null;

/** Lines with their common indent taken off, and Org's comma escape (,* and ,#+) undone. */
function dedent(lines) {
  const indent = lines.reduce((n, l) => (blank(l) ? n : Math.min(n, l.length - l.trimStart().length)), Infinity);
  return lines.map((l) => (blank(l) ? '' : l.slice(indent)).replace(/^([ \t]*),(\*|#\+)/, '$1$2')).join('\n').replace(/\n+$/, '');
}

/** An Org link target as a safe address, else null: file:x.org becomes ./x.org (its ::search dropped), #id stays. */
function address(target) {
  const file = /^file:(.*)$/i.exec(target);
  if (file) {
    const p = file[1].replace(/::.*$/s, '');
    if (p === '' || p.startsWith('~')) return null;
    return safeUrl(/^(?:\/|\.\.?\/)/.test(p) ? p : `./${p}`);
  }
  return safeUrl(target);
}

/** Where a mark opened at `i` closes: the same character after no white space, before the end or a POST character; else -1. */
function closing(s, i) {
  for (let j = s.indexOf(s[i], i + 2); j !== -1; j = s.indexOf(s[i], j + 1)) {
    if (!/\s/.test(s[j - 1]) && (j + 1 === s.length || POST.test(s[j + 1]))) return j;
  }
  return -1;
}

function inline(st, s, depth = 0) {
  const out = [];
  let words = '';
  const put = (nodes) => {
    if (words) out.push(text(words));
    words = '';
    for (const n of nodes) out.push(n);
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const before = i === 0 ? ' ' : s[i - 1];
    if (c === '[') {
      LINK.lastIndex = i;
      const link = LINK.exec(s);
      if (link) {
        const target = link[1].replace(/\\(.)/g, '$1');
        const label = link[2] === undefined ? [text(target)] : depth < LIMIT ? inline(st, link[2], depth + 1) : [text(link[2])];
        const href = address(target);
        put(href === null ? label : [{ type: 'link', href, children: label.length ? label : [text(href)] }]);
        i = LINK.lastIndex;
        continue;
      }
      FN.lastIndex = i;
      const fn = FN.exec(s);
      const n = fn && (fn[2] === undefined ? st.numbers.get(fn[1]) : st.notes.push({ text: fn[2].trim() }));
      if (n) {
        if (fn[2] !== undefined && fn[1] && !st.numbers.has(fn[1])) st.numbers.set(fn[1], n);
        put([text(`[${n}]`)]);
        i = FN.lastIndex;
        continue;
      }
    }
    if (c === 'h' && PRE.test(before)) {
      URL.lastIndex = i;
      const url = URL.exec(s)?.[0].replace(/[.,;:!?)]+$/, '');
      if (url && safeUrl(url)) {
        put([{ type: 'link', href: url, children: [text(url)] }]);
        i += url.length;
        continue;
      }
    }
    if ((c in MARKS || c === '=' || c === '~') && PRE.test(before) && s[i + 1] !== undefined && !/\s/.test(s[i + 1])) {
      const end = closing(s, i);
      if (end !== -1) {
        const body = s.slice(i + 1, end);
        if (c === '=' || c === '~') put([{ type: 'code', value: body }]);
        else put(depth < LIMIT ? [{ type: MARKS[c], children: inline(st, body, depth + 1) }] : [text(s.slice(i, end + 1))]);
        i = end + 1;
        continue;
      }
    }
    words += c;
    i += 1;
  }
  if (words) out.push(text(words));
  return merge(out);
}

/** The [fn:name] definitions at the margin, outside #+BEGIN blocks: their lines skipped, their notes in order, each name its number. */
function footnotes(st) {
  let end = null;
  for (let i = 0; i < st.lines.length; i++) {
    const line = st.lines[i];
    if (end) {
      if (end.test(line)) end = null;
      continue;
    }
    const begin = BEGIN.exec(line);
    if (begin) {
      end = endOf(begin[1]);
      continue;
    }
    const d = FOOTDEF.exec(line);
    if (!d) continue;
    const words = [d[2]];
    st.skip.add(i);
    while (i + 1 < st.lines.length && !blank(st.lines[i + 1]) && !FOOTDEF.test(st.lines[i + 1]) && !HEADING.test(st.lines[i + 1])) {
      words.push(st.lines[++i].trim());
      st.skip.add(i);
    }
    st.notes.push({ text: words.join(' ').trim() });
    if (!st.numbers.has(d[1])) st.numbers.set(d[1], st.notes.length);
  }
}

/** A heading's words as its content, a TODO or DONE keyword, [#A] priority and :tags: taken off and named. */
function heading(st, stars, words, at, line) {
  let rest = words;
  const dropped = [];
  const take = (re) => {
    const m = re.exec(rest);
    if (!m) return;
    dropped.push(m[1]);
    rest = rest.slice(0, m.index) + rest.slice(m.index + m[0].length);
  };
  take(/^(TODO|DONE)(?:[ \t]+|$)/);
  take(/^(\[#[A-Za-z0-9]\])(?:[ \t]+|$)/);
  take(/(?:^|[ \t]+)(:(?:[\w@#%]+:)+)$/);
  const content = inline(st, rest.trim());
  if (!content.length) return null;
  if (dropped.length) st.notices.push({ code: 'org_heading_words_dropped', path: at, line, words: dropped, fix: 'a TODO keyword, priority and tags have no place on a heading; write them in its words to keep them' });
  return { type: 'heading', level: Math.min(6, stars.length), content };
}

/** A table's lines as a table block: a |---+---| rule under its first row (a top border aside) makes that row its head. */
function table(st, all) {
  const top = all.findIndex((l) => !TABLE_RULE.test(l));
  if (top === -1) return null;
  const lines = all.slice(top);
  const ruled = lines.findIndex((l) => TABLE_RULE.test(l));
  const grid = lines.filter((l) => !TABLE_RULE.test(l)).map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(st, c.trim())));
  const width = grid.reduce((n, r) => Math.max(n, r.length), 0);
  const rows = grid.map((r) => Array.from({ length: width }, (_, j) => r[j] ?? []));
  return ruled > 0 ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows };
}

/** The list whose first item is at `from`: its items at one indent, each one's deeper lines its children. */
function list(st, from, to, at, depth) {
  const first = itemOf(st.lines[from]);
  const ordered = /\d/.test(first.marker);
  const items = [];
  let i = from;
  while (i < to) {
    const it = itemOf(st.lines[i]);
    if (!it || it.indent !== first.indent || /\d/.test(it.marker) !== ordered) break;
    let end = i + 1;
    for (let blanks = 0; end < to; end++) {
      if (blank(st.lines[end])) {
        if (++blanks === 2) break;
        continue;
      }
      if (indentOf(st.lines[end]) <= it.indent) break;
      blanks = 0;
    }
    const box = CHECK.exec(it.rest);
    const words = [box ? it.rest.slice(box[0].length) : it.rest];
    let k = i + 1;
    while (k < end && !blank(st.lines[k]) && !opens(st.lines[k])) words.push(st.lines[k++].trim());
    const children = blocks(st, k, end, `${at}/items/${items.length}/children`, [], depth + 1);
    items.push({ content: inline(st, words.join(' ').trim()), box: box?.[1], children, number: Number.parseInt(it.marker, 10) });
    i = end;
  }
  const task = items.some((it) => it.box !== undefined);
  const block = task
    ? { type: 'list', ordered: false, task: true, items: items.map((it) => ({ content: it.content, checked: it.box === 'x' || it.box === 'X', ...(it.children.length ? { children: it.children } : {}) })) }
    : { type: 'list', ordered, items: items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) };
  if (ordered && !task && Number.isSafeInteger(items[0].number) && items[0].number !== 1) block.start = items[0].number;
  return { block, next: i };
}

/** The :END: line of the drawer opened at `i`, before the next heading; else -1. */
function drawerEnd(st, i, to) {
  for (let j = i + 1; j < to && !HEADING.test(st.lines[j]); j++) if (DRAWER_END.test(st.lines[j])) return j;
  return -1;
}

/** The lines from `from` to `to` as blocks, added to `out`, whose path is `base`. */
function blocks(st, from, to, base, out, depth = 0) {
  let para = [];
  const at = () => `${base}/${out.length}`;
  const add = (block) => block && out.push(block);
  const flush = () => {
    const content = para.length ? inline(st, para.join(' ')) : [];
    if (content.length) out.push({ type: 'paragraph', content });
    para = [];
  };
  let i = from;
  while (i < to) {
    const line = st.lines[i];
    if (st.skip.has(i) || blank(line) || COMMENT.test(line)) {
      flush();
      i += 1;
      continue;
    }
    if (!para.length || opens(line)) flush();
    let m;
    if ((m = HEADING.exec(line))) {
      add(heading(st, m[1], m[2] ?? '', at(), i + 1));
      i += 1;
    } else if ((m = BEGIN.exec(line))) {
      const name = m[1].toUpperCase();
      const end = endOf(m[1]);
      let j = i + 1;
      while (j < to && !end.test(st.lines[j])) j++;
      const body = st.lines.slice(i + 1, j);
      const lang = (m[2] ?? '').split(/\s+/)[0];
      if (name === 'SRC' || name === 'EXPORT') add({ type: 'code', value: dedent(body), ...(lang ? { lang } : {}) });
      else if (name === 'EXAMPLE') add({ type: 'code', value: dedent(body) });
      else if (name === 'QUOTE') {
        const parts = dedent(body).split(/\n[ \t]*\n/).map((p) => inline(st, p.replace(/\s*\n\s*/g, ' ').trim())).filter((p) => p.length);
        if (parts.length) add({ type: 'blockquote', content: merge(parts.flatMap((p, n) => (n ? [text('\n'), ...p] : p))) });
      } else if (CALLOUTS.has(name) && depth < LIMIT) {
        const inner = blocks(st, i + 1, j, `${at()}/slots/body`, [], depth + 1);
        const content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
        add({ type: 'callout', tone: toneOf(name), content, ...(inner.length ? { slots: { body: inner } } : {}) });
      } else if (name !== 'COMMENT') blocks(st, i + 1, j, base, out, depth + 1);
      i = j + 1;
    } else if ((m = KEYWORD.exec(line))) {
      const key = m[1].toUpperCase();
      if (key === 'TITLE') st.title = st.title ? `${st.title} ${m[2]}` : m[2];
      else if (key === 'FILETAGS') st.meta.tags = m[2].split(/[:\s]+/).filter(Boolean);
      else if (Object.hasOwn(META, key)) st.meta[META[key]] = m[2];
      else if (key === 'INCLUDE') {
        st.notices.push({ code: 'org_include_kept_as_text', path: at(), line: i + 1, fix: 'paste the included file in, or import it as its own doc' });
        out.push({ type: 'paragraph', content: [text(line.trim())] });
      } else st.notices.push({ code: 'org_keyword_dropped', path: base, line: i + 1, name: m[1], fix: `#+${m[1]} has no place in a doc` });
      i += 1;
    } else if ((m = DRAWER.exec(line)) && m[1].toUpperCase() !== 'END' && drawerEnd(st, i, to) !== -1) {
      const j = drawerEnd(st, i, to);
      st.notices.push({ code: 'org_drawer_dropped', path: base, line: i + 1, lines: j - i + 1, name: m[1], fix: 'a drawer has no place in a doc; write what it holds as text to keep it' });
      i = j + 1;
    } else if (RULE.test(line)) {
      out.push({ type: 'divider' });
      i += 1;
    } else if (TABLE.test(line)) {
      let j = i;
      while (j < to && TABLE.test(st.lines[j])) j++;
      add(table(st, st.lines.slice(i, j)));
      i = j;
    } else if (FIXED.test(line)) {
      let j = i;
      while (j < to && FIXED.test(st.lines[j])) j++;
      out.push({ type: 'code', value: st.lines.slice(i, j).map((l) => FIXED.exec(l)[1] ?? '').join('\n') });
      i = j;
    } else if (itemOf(line) && depth < LIMIT) {
      const { block, next } = list(st, i, to, at(), depth);
      out.push(block);
      i = next;
    } else {
      para.push(line.trim());
      i += 1;
    }
  }
  flush();
  return out;
}

/**
 * An Org file's text as { doc, notices }: doc { title?, meta?, blocks } that passes validate, its
 * notices { code, path, line, ... } in the order met. Never throws.
 */
export function fromOrg(org) {
  const lines = (typeof org === 'string' ? org : '').replace(/\r\n?/g, '\n').split('\n');
  const st = { lines, skip: new Set(), notes: [], numbers: new Map(), notices: [], title: '', meta: {} };
  footnotes(st);
  const out = blocks(st, 0, lines.length, '/blocks', []);
  if (st.notes.length) out.push({ type: 'footnote', notes: st.notes });
  const doc = { ...(st.title ? { title: st.title } : {}), ...(Object.keys(st.meta).length ? { meta: st.meta } : {}), blocks: out };
  return { doc, notices: st.notices };
}
