// SPDX-License-Identifier: Apache-2.0
// reStructuredText as a doc: the common subset Python projects and Sphinx sites write, read line by
// line. Section titles by their adornment (an underline, or an overline and underline), levels in
// the order their styles are first seen; a first title whose style no other title uses is the doc's
// title. Paragraphs; bullet and enumerated lists nested by indent (#. counts itself, a first number
// is kept as start); literal blocks after :: and code-block, code and sourcecode directives as code;
// simple and grid tables, a header row as head; the admonitions as callouts with the tones > [!type]
// gives; image and figure; .. _label: before a section as its id and :ref:`label` a #link to it;
// named targets and `words <url>`_ as links; a field list at the top as meta. Anything else
// (other directives, roles, substitutions) keeps its words, with one notice per kind.

import { toneOf } from './admonition-import.js';
import { merge, text } from './from-markdown-inline.js';
import { safeUrl } from './util.js';

/** A construct read as its words: one notice per kind, `kind` naming it (`toctree directive`). */
export const RST_KEPT_AS_TEXT = 'rst_kept_as_text';

const CALLOUTS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);
// Directives whose argument is a setting or a path, not words: only their notice is kept.
const NO_WORDS = new Set(['highlight', 'default-role', 'currentmodule', 'module', 'index', 'meta', 'sectnum', 'role', 'include', 'literalinclude']);
// Roles that name code (Sphinx's Python domain, :code:, :file: and kin): their words as inline code.
const CODE_ROLES = /^(?:(?:py:)?(?:func|meth|class|mod|attr|exc|data|obj|const)|code|literal|file|samp|kbd|command|program|envvar|option)$/;
// Each level read inside another (a list item, a quote, a directive's body) costs validate a few
// levels of the doc; past this many, a body is kept as one paragraph of its words.
const MAX_NEST = 16;

const ADORN = /^([!-/:-@[-`{-~])\1+$/;
const BULLET = /^([-*+\u2022\u2023\u2043])(?: +|$)/;
const ENUM = /^(?:(\d+|#|[a-zA-Z]|[ivxlcdm]+|[IVXLCDM]+)([.)])|\((\d+|#|[a-zA-Z]|[ivxlcdm]+|[IVXLCDM]+)\))(?: +|$)/;
const FIELD = /^:([^:\s][^:]*):(?: +(.*))?$/;
const GRID = /^\+(?:[-=]+\+)+$/;
const SIMPLE = /^=+(?: +=+)+$/;
const INLINE = /\\(.)|``(.+?)``|:([A-Za-z][\w.+:-]*):`([^`]+)`|`([^`]+)`(__?)|`([^`]+)`|(?<![\w*])\*\*(\S(?:[^*]*\S)?)\*\*|(?<![\w*])\*(\S(?:[^*]*\S)?)\*|\|(\S(?:[^|]*\S)?)\|(?:__?)?|(?<![\w`])([A-Za-z0-9](?:[\w.-]*[A-Za-z0-9])?)_(?!\w)/gs;

const blank = (s) => s.trim() === '';
const indent = (s) => s.length - s.trimStart().length;
const adorn = (s) => s !== undefined && s !== '..' && ADORN.test(s);
const key = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const labelId = (name) => name.trim().toLowerCase().replace(/\s+/g, '-');
const plain = (s) => s.replace(/``|\*\*|[*`]|:[\w.+:-]+:(?=`)/g, '');
const para = (content) => (content.length ? [{ type: 'paragraph', content }] : []);
const link = (href, children) => ({ type: 'link', href, children });
const codeBlock = (value, lang) => (lang ? { type: 'code', value, lang } : { type: 'code', value });
const words = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : words(n.children ?? []))).join('');
const size = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : v);

function tabs(s) {
  if (!s.includes('\t')) return s;
  let out = '';
  for (const ch of s) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
  return out;
}

// The end (exclusive, trailing blanks left out) of the lines from `from` that are blank or indented `min` or more.
function runEnd(ls, from, min) {
  let end = from;
  for (let j = from; j < ls.length; j++) {
    if (blank(ls[j].s)) continue;
    if (indent(ls[j].s) < min) break;
    end = j + 1;
  }
  return end;
}

function dedent(ls) {
  const k = ls.reduce((min, l) => (blank(l.s) ? min : Math.min(min, indent(l.s))), Infinity);
  return k === Infinity ? ls : ls.map((l) => ({ s: l.s.slice(k), n: l.n }));
}

/** A section title at line i: { text, style, n, next }, else null. */
function titleAt(ls, i) {
  const [a, b, c] = [ls[i]?.s, ls[i + 1]?.s, ls[i + 2]?.s];
  if (adorn(a) && b !== undefined && !blank(b) && !adorn(b) && adorn(c) && c[0] === a[0]) return { text: b.trim(), style: `o${a[0]}`, n: ls[i + 1].n, next: i + 3 };
  if (a !== undefined && !blank(a) && indent(a) === 0 && !adorn(a) && adorn(b) && (b.length >= 3 || b.length >= a.length)) return { text: a.trim(), style: `u${b[0]}`, n: ls[i].n, next: i + 2 };
  return null;
}

function notice(ctx, kind, line) {
  if (ctx.kinds.has(kind)) return;
  ctx.kinds.add(kind);
  ctx.notices.push({ code: RST_KEPT_AS_TEXT, path: `/blocks/${ctx.top.length}`, line, kind, fix: `${kind} kept as its words` });
}

// Targets (`.. _name: url`), labels before a section, the title styles in order, and the doc's title.
function survey(ls, ctx) {
  const titles = [];
  let labels = [];
  let start = true;
  for (let i = 0; i < ls.length; i++) {
    const s = ls[i].s;
    if (blank(s)) {
      start = true;
      continue;
    }
    const t = /^\s*\.\.\s+_(`[^`]+`|[^:`][^:]*):(?:\s+(\S.*))?$/.exec(s);
    if (t) {
      const name = t[1].replace(/^`|`$/g, '');
      if (t[2]) ctx.targets.set(key(name), t[2].trim());
      else if (indent(s) === 0) labels.push(name);
      start = true;
      continue;
    }
    const title = start ? titleAt(ls, i) : null;
    if (title) {
      titles.push(title);
      for (const name of labels) ctx.labels.set(labelId(name), { id: labelId(labels[0]), title: plain(title.text) });
      if (labels.length) ctx.ids.set(title.n, labelId(labels[0]));
      i = title.next - 1;
    }
    labels = [];
    start = Boolean(title);
  }
  for (const t of titles) if (!ctx.styles.includes(t.style)) ctx.styles.push(t.style);
  if (titles.length && titles.filter((t) => t.style === titles[0].style).length === 1) ctx.titleLine = titles[0].n;
}

function href(url) {
  const u = String(url).replace(/\s+/g, '');
  if (u === '') return null;
  return safeUrl(/^[A-Za-z][\w+.-]*:/.test(u) || /^(?:[#?/]|\.\.?\/)/.test(u) ? u : `./${u}`);
}

function reference(body, under, ctx) {
  const m = /^([\s\S]*?)\s*<([^<>]+)>$/.exec(body);
  const said = m ? m[1] || m[2] : body;
  let url = m ? m[2] : ctx.targets.get(key(body));
  if (m && url.endsWith('_')) url = ctx.targets.get(key(url.slice(0, -1)));
  else if (m && under === '_' && m[1] && !ctx.targets.has(key(m[1]))) ctx.targets.set(key(m[1]), m[2]);
  const to = url === undefined ? null : href(url);
  return to ? [link(to, [text(said)])] : [text(said)];
}

function role(name, body, ctx, n) {
  const m = /^([\s\S]*?)\s*<([^<>]+)>$/.exec(body);
  if (name === 'ref') {
    const label = ctx.labels.get(labelId(m ? m[2] : body));
    if (label) return [link(`#${label.id}`, [text(m?.[1] || label.title)])];
    notice(ctx, ':ref: to a label not on this page', n);
    return [text(m ? m[1] || m[2] : body)];
  }
  notice(ctx, `:${name}: role`, n);
  let said = m ? m[1] || m[2] : body;
  if (said.startsWith('~')) said = said.slice(1).split('.').pop();
  said = said.replace(/^!/, '');
  return CODE_ROLES.test(name) ? [{ type: 'code', value: said }] : [text(said)];
}

/** One paragraph's text as inline nodes; `n` its line, for notices. */
function inline(src, ctx, n) {
  const out = [];
  let at = 0;
  for (const m of src.matchAll(INLINE)) {
    out.push(text(src.slice(at, m.index)));
    at = m.index + m[0].length;
    if (m[1] !== undefined) out.push(text(/\s/.test(m[1]) ? '' : m[1]));
    else if (m[2] !== undefined) out.push({ type: 'code', value: m[2] });
    else if (m[3] !== undefined) out.push(...role(m[3].toLowerCase(), m[4], ctx, n));
    else if (m[5] !== undefined) out.push(...reference(m[5], m[6], ctx));
    else if (m[7] !== undefined) out.push({ type: 'em', children: [text(m[7])] });
    else if (m[8] !== undefined) out.push({ type: 'strong', children: [text(m[8])] });
    else if (m[9] !== undefined) out.push({ type: 'em', children: [text(m[9])] });
    else if (m[10] !== undefined) {
      notice(ctx, 'substitution', n);
      out.push(text(m[10]));
    } else {
      const url = ctx.targets.get(key(m[11]));
      const to = url === undefined ? null : href(url);
      out.push(to ? link(to, [text(m[11])]) : text(m[0]));
    }
  }
  out.push(text(src.slice(at)));
  return merge(out);
}

const lineText = (ls) => ls.map((l) => l.s.trim()).filter(Boolean).join(' ');

function directive(name, arg, body, n, ctx, depth, out) {
  const opts = {};
  let k = 0;
  for (; k < body.length; k++) {
    const m = /^:([\w-]+):(?:\s+(.*))?$/.exec(body[k].s);
    if (!m) break;
    opts[m[1].toLowerCase()] = (m[2] ?? '').trim();
  }
  const rest = body.slice(k);
  if (CODE.has(name)) {
    const from = rest.findIndex((l) => !blank(l.s));
    const value = from < 0 ? '' : dedent(rest.slice(from)).map((l) => l.s).join('\n');
    if (value !== '') out.push(codeBlock(value, arg.split(/\s+/)[0]));
    return;
  }
  if (CALLOUTS.has(name) || name === 'admonition') {
    const titled = name === 'admonition';
    const blocks = parse([...(arg && !titled ? [{ s: arg, n }] : []), ...rest], ctx, depth + 1);
    const lead = blocks[0]?.type === 'paragraph';
    const callout = { type: 'callout', tone: titled ? 'info' : toneOf(name), ...(titled && arg ? { title: arg } : {}), content: lead ? blocks[0].content : [] };
    const inner = lead ? blocks.slice(1) : blocks;
    out.push(inner.length ? { ...callout, slots: { body: inner } } : callout);
    return;
  }
  if (name === 'image' || name === 'figure') {
    const src = href(arg);
    const blocks = name === 'figure' ? parse(rest, ctx, depth + 1) : [];
    if (!src) {
      notice(ctx, `${name} with an address import refuses`, n);
      out.push(...para(opts.alt ? [text(opts.alt)] : []), ...blocks);
      return;
    }
    const image = { type: 'image', src, ...(opts.alt ? { alt: opts.alt } : {}), ...(opts.width ? { width: size(opts.width) } : {}), ...(opts.height ? { height: size(opts.height) } : {}) };
    if (name === 'image') {
      out.push(image);
      return;
    }
    const caption = blocks[0]?.type === 'paragraph' ? words(blocks[0].content) : '';
    out.push({ type: 'figure', child: image, ...(caption ? { caption } : {}) }, ...(caption ? blocks.slice(1) : blocks));
    return;
  }
  notice(ctx, `${name} directive`, n);
  if (!NO_WORDS.has(name)) out.push(...para(inline(arg, ctx, n)), ...parse(rest, ctx, depth + 1));
}

function markerOf(s) {
  const b = BULLET.exec(s);
  if (b) return { kind: `b${b[1]}`, width: b[0].length, rest: s.slice(b[0].length), num: null };
  const e = ENUM.exec(s);
  if (!e) return null;
  const v = e[1] ?? e[3];
  const form = e[2] ?? '(';
  return { kind: `e${form}${/^(?:\d+|#)$/.test(v) ? 'd' : 'a'}`, width: e[0].length, rest: s.slice(e[0].length), num: /^\d+$/.test(v) ? Number(v) : null };
}

function list(ls, i, first, ctx, depth, out) {
  const items = [];
  let j = i;
  for (;;) {
    const m = markerOf(ls[j].s);
    let col = m.width;
    if (m.rest.trim() === '') {
      let x = j + 1;
      while (x < ls.length && blank(ls[x].s)) x++;
      if (x < ls.length) col = Math.max(1, indent(ls[x].s));
    }
    const end = runEnd(ls, j + 1, col);
    const lines = [{ s: m.rest, n: ls[j].n }, ...ls.slice(j + 1, end).map((l) => ({ s: l.s.slice(col), n: l.n }))];
    const blocks = parse(lines, ctx, depth + 1);
    const content = merge(blocks.filter((b) => b.type === 'paragraph').flatMap((b, x) => [...(x ? [text(' ')] : []), ...b.content]));
    const children = blocks.filter((b) => b.type !== 'paragraph');
    if (content.length || children.length) items.push(children.length ? { content, children } : content);
    j = end;
    let k = j;
    while (k < ls.length && blank(ls[k].s)) k++;
    if (k >= ls.length || indent(ls[k].s) !== 0 || markerOf(ls[k].s)?.kind !== first.kind) break;
    j = k;
  }
  const ordered = first.kind.startsWith('e');
  if (items.length) out.push({ type: 'list', ordered, items, ...(ordered && first.num !== null && first.num !== 1 ? { start: first.num } : {}) });
  return j;
}

function gridTable(ls, i, ctx, out) {
  let end = i;
  while (end < ls.length && /^[+|]/.test(ls[end].s)) end++;
  const cols = [...ls[i].s].flatMap((ch, x) => (ch === '+' ? [x] : []));
  let head = null;
  let rows = [];
  let cur = null;
  let spans = false;
  for (let j = i + 1; j < end; j++) {
    const s = ls[j].s;
    if (s.startsWith('+')) {
      if (cur) rows.push(cur);
      cur = null;
      if (s.includes('=') && head === null && rows.length) {
        head = rows.reduce((a, r) => a.map((x, c) => [...x, ...r[c]]));
        rows = [];
      }
      continue;
    }
    cur ??= cols.slice(1).map(() => []);
    for (let c = 0; c + 1 < cols.length; c++) {
      if (c > 0 && s[cols[c]] !== '|') spans = true;
      const cell = s.slice(cols[c] + 1, cols[c + 1]).trim();
      if (/^[-=]+$/.test(cell)) spans = true;
      else if (cell) cur[c].push(cell);
    }
  }
  if (cur) rows.push(cur);
  if (spans) notice(ctx, 'table cell span', ls[i].n);
  const cell = (parts) => inline(parts.join(' '), ctx, ls[i].n);
  out.push({ type: 'table', ...(head ? { head: head.map(cell) } : {}), rows: rows.map((r) => r.map(cell)) });
  return end;
}

// A simple table from its top border at i, or -1 when no border closes it.
function simpleTable(ls, i, ctx, out) {
  const cols = [...ls[i].s.matchAll(/=+/g)].map((m) => m.index);
  const cut = (s) => cols.map((c, x) => s.slice(c, cols[x + 1]).trim());
  let head = null;
  let rows = [];
  for (let j = i + 1; j < ls.length; j++) {
    const s = ls[j].s;
    if (SIMPLE.test(s)) {
      const after = ls[j + 1]?.s;
      if (head !== null || after === undefined || blank(after)) {
        const cell = (v) => inline(v, ctx, ls[i].n);
        out.push({ type: 'table', ...(head?.length ? { head: head.map(cell) } : {}), rows: rows.map((r) => r.map(cell)) });
        return j + 1;
      }
      head = rows.length ? rows.reduce((a, r) => a.map((v, x) => [v, r[x]].filter(Boolean).join(' '))) : [];
      rows = [];
      continue;
    }
    if (blank(s) || /^[-\s]+$/.test(s)) continue;
    const cells = cut(s);
    if (rows.length && cells[0] === '') rows[rows.length - 1] = rows.at(-1).map((v, x) => [v, cells[x]].filter(Boolean).join(' '));
    else rows.push(cells);
  }
  return -1;
}

// The block at line i (not blank) into `out`; the line after it.
function step(ls, i, ctx, depth, out) {
  const { s, n } = ls[i];
  if (indent(s) > 0) {
    const end = runEnd(ls, i, 1);
    const inner = parse(dedent(ls.slice(i, end)), ctx, depth + 1);
    if (inner.length === 1 && inner[0].type === 'paragraph') out.push({ type: 'blockquote', content: inner[0].content });
    else out.push(...inner);
    return end;
  }
  const title = depth === 0 ? titleAt(ls, i) : null;
  if (title) {
    const content = inline(title.text, ctx, title.n);
    if (title.n === ctx.titleLine) ctx.title = words(content);
    else if (content.length) {
      const id = ctx.ids.get(title.n);
      out.push({ type: 'heading', level: Math.min(6, Math.max(1, ctx.styles.indexOf(title.style) + 1)), ...(id ? { id } : {}), content });
    }
    return title.next;
  }
  if (/^\.\.(?:\s|$)/.test(s)) {
    const end = runEnd(ls, i + 1, 1);
    const body = dedent(ls.slice(i + 1, end));
    const rest = s.slice(2).trim();
    const d = /^([A-Za-z][\w:.+-]*)::(?:\s+(.*))?$/.exec(rest);
    if (/^\|[^|]+\|/.test(rest)) notice(ctx, 'substitution', n);
    else if (/^\[[^\]]+\]/.test(rest)) {
      notice(ctx, 'footnote', n);
      out.push(...para(inline(lineText([{ s: rest, n }, ...body]), ctx, n)));
    } else if (d && !rest.startsWith('_')) directive(d[1].toLowerCase(), (d[2] ?? '').trim(), body, n, ctx, depth, out);
    return end;
  }
  if (depth === 0 && !ctx.top.length && FIELD.test(s)) {
    let j = i;
    while (j < ls.length && FIELD.test(ls[j].s)) {
      const [, name, value = ''] = FIELD.exec(ls[j].s);
      const end = runEnd(ls, j + 1, 1);
      const said = lineText([{ s: value, n }, ...ls.slice(j + 1, end)]);
      ctx.meta[name.trim().toLowerCase()] = said === '' ? true : said;
      j = end;
    }
    return j;
  }
  if (GRID.test(s)) return gridTable(ls, i, ctx, out);
  if (SIMPLE.test(s)) {
    const end = simpleTable(ls, i, ctx, out);
    if (end > 0) return end;
  }
  if (adorn(s) && s.length >= 4 && (ls[i + 1] === undefined || blank(ls[i + 1].s))) {
    out.push({ type: 'divider' });
    return i + 1;
  }
  const marker = markerOf(s);
  const after = ls[i + 1]?.s;
  if (marker && (marker.kind.startsWith('b') || after === undefined || blank(after) || indent(after) > 0 || markerOf(after)?.kind === marker.kind)) return list(ls, i, marker, ctx, depth, out);
  if (/^>>>(?:\s|$)/.test(s)) {
    let j = i;
    while (j < ls.length && !blank(ls[j].s)) j++;
    out.push(codeBlock(ls.slice(i, j).map((l) => l.s).join('\n'), 'python'));
    return j;
  }
  if (/^\|(?: |$)/.test(s)) {
    let j = i;
    const parts = [];
    while (j < ls.length && /^\|(?: |$)/.test(ls[j].s)) {
      parts.push(inline(ls[j].s.slice(2).trim(), ctx, ls[j].n));
      j++;
    }
    out.push(...para(merge(parts.flatMap((p, x) => [...(x ? [text('\n')] : []), ...p]))));
    return j;
  }
  let j = i + 1;
  while (j < ls.length && !blank(ls[j].s) && indent(ls[j].s) === 0) j++;
  if (FIELD.test(s)) notice(ctx, 'field list', n);
  let said = lineText(ls.slice(i, j));
  if (!said.endsWith('::') && j < ls.length && !blank(ls[j].s)) {
    // A term with its definition indented under it: the term in bold, then the definition's blocks.
    notice(ctx, 'definition list', n);
    const end = runEnd(ls, j, 1);
    const term = inline(said, ctx, n);
    out.push(...para(term.length ? [{ type: 'strong', children: term }] : []), ...parse(dedent(ls.slice(j, end)), ctx, depth + 1));
    return end;
  }
  if (!said.endsWith('::')) {
    out.push(...para(inline(said, ctx, n)));
    return j;
  }
  said = said === '::' ? '' : /\s::$/.test(said) ? said.replace(/\s+::$/, '') : said.slice(0, -1);
  out.push(...para(inline(said, ctx, n)));
  let k = j;
  while (k < ls.length && blank(ls[k].s)) k++;
  if (k >= ls.length || indent(ls[k].s) === 0) return j;
  const end = runEnd(ls, k, 1);
  out.push(codeBlock(dedent(ls.slice(k, end)).map((l) => l.s).join('\n')));
  return end;
}

function parse(ls, ctx, depth) {
  const out = [];
  if (depth === 0) ctx.top = out;
  if (depth > MAX_NEST) {
    notice(ctx, `nesting past ${MAX_NEST} levels`, ls[0]?.n ?? 1);
    return para([text(lineText(ls))].filter((t) => t.value));
  }
  let i = 0;
  while (i < ls.length) i = blank(ls[i].s) ? i + 1 : step(ls, i, ctx, depth, out);
  return out;
}

/**
 * reStructuredText as { doc, notices }: the doc's title and meta from its lone first title and its
 * top field list, its blocks the common subset Sphinx projects write; each construct kept as its
 * words is one RST_KEPT_AS_TEXT notice per kind, { code, path, line, kind, fix }. Never throws.
 */
export function fromRst(source) {
  const ls = String(source ?? '').replace(/^\uFEFF/, '').split(/\r\n?|\n/).map((s, x) => ({ s: tabs(s).trimEnd(), n: x + 1 }));
  const ctx = { notices: [], kinds: new Set(), targets: new Map(), labels: new Map(), ids: new Map(), styles: [], titleLine: -1, title: undefined, meta: {}, top: [] };
  survey(ls, ctx);
  const blocks = parse(ls, ctx, 0);
  const doc = { ...(ctx.title ? { title: ctx.title } : {}), ...(Object.keys(ctx.meta).length ? { meta: ctx.meta } : {}), blocks };
  return { doc, notices: ctx.notices };
}
