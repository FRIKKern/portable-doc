// SPDX-License-Identifier: Apache-2.0
// fromOrg: an Emacs Org file as a doc. #+TITLE is its title; #+AUTHOR, #+DATE, #+LANGUAGE and
// #+FILETAGS its meta. * headings (TODO or DONE, [#A] and :tags: as the heading's meta), paragraphs,
// - + and 1. lists nested by indent with [ ] [X] [-] boxes, #+BEGIN_SRC and EXAMPLE as code, QUOTE
// as a quote, NOTE, WARNING and TIP as callouts, | tables | (a |---+---| rule under the first row
// makes it the head), *bold* /italic/ _underline_ +strike+ =verbatim= ~code~, [[target][words]]
// links and [fn:name] footnotes as one footnote block. A drawer and any other #+ setting are left
// out, and an #+INCLUDE kept as text, each with a notice. Never throws.

import { toneOf } from './admonition-import.js';
import { safeUrl, str } from './util.js';

const MAX_NEST = 16; // lists, #+BEGIN blocks and marks nested deeper read as text or code
const HEADING = /^(\*+)[ \t]+(.*)$/;
const KEYWORD = /^[ \t]*#\+(\w+):(.*)$/;
const BEGIN = /^[ \t]*#\+begin_(\w+)(.*)$/i;
const END_BLOCK = /^[ \t]*#\+end_(\w+)[ \t]*$/i;
const DRAWER = /^[ \t]*:([\w-]+):[ \t]*$/;
const END = /^[ \t]*:end:[ \t]*$/i;
const ITEM = /^([ \t]*)([-+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const BOX = /^\[([ xX-])\](?:[ \t]+|$)/;
const TABLE = /^[ \t]*\|/;
const RULE = /^[ \t]*\|[-+:| \t]*$/;
const FOOTDEF = /^\[fn:([^\]\s:]+)\](?:[ \t]+(.*))?$/;
const MARKER = /\[fn:([^\]\s:]+)\]/g;
const COMMENT = /^[ \t]*#(?:[ \t]|$)/;
const DIVIDER = /^[ \t]*-{5,}[ \t]*$/;
// A link, else a mark: its sign after a space, ( { ' " or - and before one, or punctuation.
const SPAN = /\[\[([^[\]\n]+)\](?:\[([^[\]\n]+)\])?\]|(?<![^\s\-({'"])([*/_+=~])(\S(?:[^\n]{0,500}?\S)?)\3(?![^\s\-.,:;!?'")}\]])/g;
const MARKS = { '*': 'strong', '/': 'em', _: 'underline', '+': 'strikethrough' };
const META = new Set(['author', 'date', 'language']);
const CALLOUTS = new Set(['note', 'warning', 'tip', 'important', 'caution', 'info', 'danger']);

const t = (value) => ({ type: 'text', value });
const indentOf = (l) => /^[ \t]*/.exec(l)[0].length;
const add = (out, list) => {
  for (const x of list) out.push(x);
  return out;
};
const merge = (nodes) => nodes.reduce((out, n) => {
  const prev = out.at(-1);
  if (n.type === 'text' && prev?.type === 'text') out[out.length - 1] = t(prev.value + n.value);
  else if (n.type !== 'text' || n.value !== '') out.push(n);
  return out;
}, []);
const starts = (l) => [HEADING, BEGIN, KEYWORD, TABLE, ITEM, FOOTDEF, DIVIDER, COMMENT, DRAWER].some((re) => re.test(l));

/** A link's address: file:x.org as ./x.org (no ::search), else as written; null when not safe. */
function hrefOf(target) {
  let s = target.trim();
  if (/^file:/i.test(s)) {
    s = s.slice(5).replace(/::.*$/s, '');
    if (!/^(?:\.{1,2}\/|\/|~)/.test(s)) s = `./${s}`;
  }
  return safeUrl(s);
}

function inline(s, depth = 0) {
  if (depth > MAX_NEST) return merge([t(s)]);
  const out = [];
  let last = 0;
  for (const m of s.matchAll(SPAN)) {
    out.push(t(s.slice(last, m.index)));
    if (m[1] !== undefined) {
      const href = hrefOf(m[1]);
      const children = m[2] === undefined ? [t(m[1])] : inline(m[2], depth + 1);
      add(out, href === null ? children : [{ type: 'link', href, children }]);
    } else if (m[3] === '=' || m[3] === '~') out.push({ type: 'code', value: m[4] });
    else out.push({ type: MARKS[m[3]], children: inline(m[4], depth + 1) });
    last = m.index + m[0].length;
  }
  out.push(t(s.slice(last)));
  return merge(out);
}

function paragraph(text) {
  const content = inline(text);
  return content.length ? [{ type: 'paragraph', content }] : [];
}

function heading(m) {
  let rest = m[2].trim();
  const meta = {};
  let k;
  if ((k = /^(TODO|DONE)(?:[ \t]+|$)/.exec(rest))) [meta.todo, rest] = [k[1], rest.slice(k[0].length)];
  if ((k = /^\[#([A-Za-z0-9])\](?:[ \t]+|$)/.exec(rest))) [meta.priority, rest] = [k[1], rest.slice(k[0].length)];
  if ((k = /(?:^|[ \t])(:(?:[\w@#%]+:)+)$/.exec(rest))) [meta.tags, rest] = [k[1].split(':').filter(Boolean), rest.slice(0, k.index).trimEnd()];
  const block = { type: 'heading', level: Math.min(m[1].length, 6), content: inline(rest) };
  return Object.keys(meta).length ? { ...block, meta } : block;
}

/** The line of the first #+END_name at or after `from` and before `to`, else -1. */
function endOf(cx, name, from, to) {
  const at = cx.endsOf.get(name.toLowerCase()) ?? [];
  let [lo, hi] = [0, at.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at[mid] < from) lo = mid + 1;
    else hi = mid;
  }
  return lo < at.length && at[lo] < to ? at[lo] : -1;
}

// Code lines with their common indent taken off and Org's ,* and ,#+ escapes undone.
function dedent(body) {
  const lines = body.map((l) => l.replace(/^([ \t]*),(?=\*|#\+)/, '$1'));
  const cut = lines.reduce((n, l) => (l.trim() === '' ? n : Math.min(n, indentOf(l))), Infinity);
  return lines.map((l) => l.slice(Math.min(cut, indentOf(l)))).join('\n');
}

function special(cx, name, args, from, end, depth) {
  const kind = name.toLowerCase();
  const body = cx.lines.slice(from, end);
  if (kind === 'src' || kind === 'example' || kind === 'export' || depth >= MAX_NEST) {
    const lang = kind === 'src' || kind === 'export' ? args.trim().split(/[ \t]+/)[0] : '';
    return [lang ? { type: 'code', value: dedent(body), lang } : { type: 'code', value: dedent(body) }];
  }
  if (kind === 'quote') {
    const paras = body.join('\n').split(/\n[ \t]*\n/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join(' '));
    const content = inline(paras.filter(Boolean).join('\n'));
    return content.length ? [{ type: 'blockquote', content }] : [];
  }
  const inner = blocks(cx, from, end, depth + 1);
  if (!CALLOUTS.has(kind)) return inner; // CENTER, VERSE and others: what they hold
  const content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
  const block = { type: 'callout', tone: toneOf(kind), content };
  return [inner.length ? { ...block, slots: { body: inner } } : block];
}

function table(cx, from, to) {
  const rows = [];
  let head = null;
  let ruled = false;
  for (let i = from; i < to; i++) {
    const line = cx.lines[i];
    if (RULE.test(line) && line.includes('-')) {
      if (!ruled && rows.length) head = rows.shift();
      ruled = true;
    } else rows.push(line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
  }
  const width = [head ?? [], ...rows].reduce((n, r) => Math.max(n, r.length), 0);
  const row = (r) => Array.from({ length: width }, (_, j) => inline(r[j] ?? ''));
  if (!width) return [];
  return [head ? { type: 'table', head: row(head), rows: rows.map(row) } : { type: 'table', rows: rows.map(row) }];
}

function list(cx, from, to, indent, depth) {
  const { lines } = cx;
  const ordered = /\d/.test(ITEM.exec(lines[from])[2]);
  const items = [];
  const flush = (it) => {
    if (it.tail.length) add(it.children, paragraph(it.tail.join(' ')));
    it.tail = [];
  };
  let i = from;
  while (i < to) {
    const line = lines[i];
    const cur = items.at(-1);
    if (line.trim() === '') {
      let j = i + 1;
      while (j < to && lines[j].trim() === '') j++;
      const m = j < to ? ITEM.exec(lines[j]) : null;
      if (j < to && (indentOf(lines[j]) > indent || (m && m[1].length === indent && /\d/.test(m[2]) === ordered))) {
        i = j;
        continue;
      }
      break;
    }
    const m = ITEM.exec(line);
    const ind = indentOf(line);
    if (m && ind === indent) {
      if (/\d/.test(m[2]) !== ordered) break;
      let text = (m[3] ?? '').trim();
      const box = BOX.exec(text);
      if (box) text = text.slice(box[0].length);
      items.push({ words: [text], box: box ? box[1].toLowerCase() : null, children: [], tail: [], start: Number.parseInt(m[2], 10) });
      i++;
      continue;
    }
    if (ind <= indent) break;
    const b = depth + 1 < MAX_NEST ? BEGIN.exec(line) : null;
    const end = b ? endOf(cx, b[1], i + 1, to) : -1;
    if (end !== -1) {
      flush(cur);
      add(cur.children, special(cx, b[1], b[2], i + 1, end, depth + 1));
      i = end + 1;
    } else if (m && depth + 1 < MAX_NEST) {
      flush(cur);
      const r = list(cx, i, to, ind, depth + 1);
      cur.children.push(r.block);
      i = r.next;
    } else {
      (cur.children.length ? cur.tail : cur.words).push(line.trim());
      i++;
    }
  }
  const task = items.some((it) => it.box !== null);
  const shaped = items.map((it) => {
    flush(it);
    const content = inline(it.words.filter(Boolean).join(' '));
    const kids = it.children.length ? { children: it.children } : {};
    if (task) return { content, checked: it.box === 'x', ...kids };
    return it.children.length ? { content, ...kids } : content;
  });
  const block = task ? { type: 'list', ordered: false, task: true, items: shaped } : { type: 'list', ordered, items: shaped };
  if (ordered && !task && items[0].start !== 1) block.start = items[0].start;
  return { block, next: i };
}

function keyword(cx, m, out, line) {
  const key = m[1].toLowerCase();
  const value = m[2].trim();
  if (key === 'title') cx.title = [cx.title, value].filter(Boolean).join(' ');
  else if (key === 'filetags') cx.meta.tags = value.split(/[:\s]+/).filter(Boolean);
  else if (META.has(key)) cx.meta[key] = value;
  else if (key === 'include') {
    out.push({ type: 'paragraph', content: [t(`#+${m[1]}: ${value}`)] });
    cx.notices.push({ code: 'org_include_kept_as_text', path: '/blocks', line, fix: 'put the included file\'s text in place, or import it on its own' });
  } else cx.notices.push({ code: 'org_keyword_dropped', path: '/blocks', line, fix: `#+${m[1]} is an Org setting the doc has no place for; it is left out` });
}

function blocks(cx, from, to, depth) {
  const { lines } = cx;
  const out = [];
  let i = from;
  while (i < to) {
    const line = lines[i];
    let m;
    let end;
    if (line.trim() === '' || COMMENT.test(line)) i++;
    else if ((m = HEADING.exec(line))) {
      out.push(heading(m));
      i++;
    } else if ((m = BEGIN.exec(line)) && (end = endOf(cx, m[1], i + 1, to)) !== -1) {
      add(out, special(cx, m[1], m[2], i + 1, end, depth));
      i = end + 1;
    } else if ((m = KEYWORD.exec(line))) {
      keyword(cx, m, out, i + 1);
      i++;
    } else if (DRAWER.test(line) && !END.test(line) && cx.nextEnd[i + 1] < Math.min(to, cx.nextHead[i + 1])) {
      end = cx.nextEnd[i + 1];
      cx.notices.push({ code: 'org_drawer_dropped', path: '/blocks', line: i + 1, lines: end - i + 1, fix: `the ${line.trim()} drawer is left out; write what it holds as text to keep it` });
      i = end + 1;
    } else if (DIVIDER.test(line)) {
      out.push({ type: 'divider' });
      i++;
    } else if (TABLE.test(line)) {
      let j = i;
      while (j < to && TABLE.test(lines[j])) j++;
      add(out, table(cx, i, j));
      i = j;
    } else if ((m = ITEM.exec(line))) {
      const r = list(cx, i, to, m[1].length, depth);
      out.push(r.block);
      i = r.next;
    } else if ((m = FOOTDEF.exec(line))) {
      const words = m[2]?.trim() ? [m[2].trim()] : [];
      for (i++; i < to && lines[i].trim() !== '' && !starts(lines[i]); i++) words.push(lines[i].trim());
      cx.notes.push({ text: words.join(' ') });
      if (!cx.numbers.has(m[1])) cx.numbers.set(m[1], cx.notes.length);
    } else {
      const words = [line.trim()];
      for (i++; i < to && lines[i].trim() !== '' && !starts(lines[i]); i++) words.push(lines[i].trim());
      add(out, paragraph(words.join(' ')));
    }
  }
  return out;
}

// Each [fn:name] in text (not code) whose name has a definition as [n], n its note's place.
function numberMarkers(v, numbers) {
  if (Array.isArray(v)) for (const x of v) numberMarkers(x, numbers);
  else if (v && typeof v === 'object') {
    if (v.type === 'text' && typeof v.value === 'string') v.value = v.value.replace(MARKER, (s, k) => (numbers.has(k) ? `[${numbers.get(k)}]` : s));
    else if (v.type !== 'code') for (const x of Object.values(v)) numberMarkers(x, numbers);
  }
}

/** An Org file's text as { doc: { title?, meta?, blocks }, notices }; the doc passes validate. */
export function fromOrg(org) {
  const lines = str(org).replace(/\r\n?/g, '\n').split('\n');
  const n = lines.length;
  const nextEnd = new Array(n + 1).fill(n);
  const nextHead = new Array(n + 1).fill(n);
  const endsOf = new Map();
  for (let i = n - 1; i >= 0; i--) {
    nextEnd[i] = END.test(lines[i]) ? i : nextEnd[i + 1];
    nextHead[i] = HEADING.test(lines[i]) ? i : nextHead[i + 1];
  }
  lines.forEach((l, i) => {
    const m = END_BLOCK.exec(l);
    if (!m) return;
    const key = m[1].toLowerCase();
    if (!endsOf.has(key)) endsOf.set(key, []);
    endsOf.get(key).push(i);
  });
  const cx = { lines, notices: [], notes: [], numbers: new Map(), nextEnd, nextHead, endsOf, meta: {}, title: '' };
  const out = blocks(cx, 0, n, 0);
  if (cx.numbers.size) numberMarkers(out, cx.numbers);
  if (cx.notes.length) out.push({ type: 'footnote', notes: cx.notes });
  cx.notices.sort((a, b) => a.line - b.line);
  const doc = { ...(cx.title ? { title: cx.title } : {}), ...(Object.keys(cx.meta).length ? { meta: cx.meta } : {}), blocks: out };
  return { doc, notices: cx.notices };
}
