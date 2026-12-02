// SPDX-License-Identifier: Apache-2.0
// reStructuredText (a Sphinx project's .rst pages) as a PortableDoc doc, its common subset: section
// titles by their underline (and overline), levels in the order first seen, a lone first title the
// doc's title; paragraphs; bullet and enumerated lists nested by indent; literal blocks after `::`
// and code-block / code directives; simple and grid tables; admonitions as callouts; images and
// figures; `.. _label:` as the next block's id and :ref:`label` as a #link to it; **strong**,
// *emphasis*, ``literal`` and hyperlink references; a field list at the top as meta. Any other
// directive, role or substitution keeps its words, with one rst_kept_as_text notice per kind.

import { toneOf } from './admonition-import.js';
import { merge, text } from './from-markdown-inline.js';
import { safeUrl, str } from './util.js';

export const RST_KEPT_AS_TEXT = 'rst_kept_as_text';

const LIMIT = 24;
const ADORN = /^([!-/:-@[-`{-~])\1+[ \t]*$/;
const DIRECTIVE = /^\.\.[ \t]+([A-Za-z0-9][\w.:+-]*?)::(?:[ \t]+(.*))?$/;
const TARGET = /^\.\.[ \t]+_(`[^`]+`|[^:`][^:]*):(?:[ \t]+(.*))?$/;
const OPTION = /^:([\w-]+):(?:[ \t]+(.*))?$/;
const FIELD = /^:([^:`\s][^:`]*):(?:[ \t]+(.*))?$/;
const BULLET = /^[-*+•](?:[ \t]+|$)/;
const ENUM = /^(?:\((\d+|#)\)|(\d+|#)([.)]))(?:[ \t]+|$)/;
const GRID = /^\+(?:[-=]+\+)+[ \t]*$/;
const SIMPLE = /^=+(?:[ \t]+=+)+[ \t]*$/;
const CODE = new Set(['code-block', 'code', 'sourcecode']);
const ADMONITIONS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error']);
const INLINE = /\\([\s\S])|``([\s\S]+?)``|:([\w.:+-]+):`([^`]+)`|`([^`]+)`(?::([\w.:+-]+):|(__?))?|\*\*([\s\S]+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|\|([^|\s](?:[^|]*[^|\s])?)\|(?:__?)?|([A-Za-z0-9](?:[\w.+-]*[A-Za-z0-9])?)_(?!\w)/g;
const START = /[\s'"([{<\-/:‘“«]/;
const EMBEDDED = /^([\s\S]*?)\s*<([^<>]+)>$/;

const blank = (s) => s.trim() === '';
const ind = (s) => s.length - s.trimStart().length;
const norm = (name) => name.replace(/^`|`$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const idOf = (label) => norm(label).replace(/ /g, '-');
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// A bare relative address (_static/a.png, other.html) as ./, so it passes safeUrl as an in-doc one.
const address = (u) => safeUrl(/^[a-z][a-z0-9+.-]*:|^[/#?.]/i.test(u) ? u : `./${u}`);

function notice(ctx, kind, line) {
  if (ctx.kinds.has(kind)) return;
  ctx.kinds.add(kind);
  ctx.notices.push({ code: RST_KEPT_AS_TEXT, kind, at: ctx.at, line, fix: `${kind} is not read; its words are kept as text` });
}

/** Lines `from` on that are blank or indented at least `min`, trailing blanks left out: [lines, next]. */
function take(lines, from, min) {
  let j = from;
  while (j < lines.length && (blank(lines[j].s) || ind(lines[j].s) >= min)) j++;
  let end = j;
  while (end > from && blank(lines[end - 1].s)) end--;
  return [lines.slice(from, end), end];
}

function dedent(lines) {
  let k = Infinity;
  for (const l of lines) if (!blank(l.s)) k = Math.min(k, ind(l.s));
  return lines.map((l) => ({ s: blank(l.s) ? '' : l.s.slice(k), n: l.n }));
}

// ── inline ──────────────────────────────────────────────────────────────

function inline(src, ctx) {
  const re = new RegExp(INLINE.source, 'g');
  const out = [];
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const prev = src[m.index - 1];
    if (m[1] === undefined && prev !== undefined && !START.test(prev)) {
      re.lastIndex = m.index + 1;
      continue;
    }
    out.push(text(src.slice(last, m.index)));
    for (const node of markup(m, ctx)) out.push(node);
    last = re.lastIndex;
  }
  out.push(text(src.slice(last)));
  return merge(out);
}

function markup(m, ctx) {
  if (m[1] !== undefined) return /\s/.test(m[1]) ? [] : [text(m[1])];
  if (m[2] !== undefined) return [{ type: 'code', value: m[2] }];
  if (m[3] !== undefined) return role(m[3], m[4], ctx);
  if (m[5] !== undefined) return m[6] ? role(m[6], m[5], ctx) : m[7] ? reference(m[5], ctx) : [{ type: 'em', children: [text(m[5])] }];
  if (m[8] !== undefined) return [{ type: 'strong', children: [text(m[8])] }];
  if (m[9] !== undefined) return [{ type: 'em', children: [text(m[9])] }];
  if (m[10] !== undefined) {
    notice(ctx, 'substitution', ctx.line);
    return [text(m[10])];
  }
  const href = target(ctx, m[11]);
  return href ? [{ type: 'link', href, children: [text(m[11])] }] : [text(m[0])];
}

// A named target's address, through one `.. _a: b_` alias; null when none or not a safe address.
function target(ctx, name) {
  let url = ctx.targets.get(norm(name));
  if (url && /^\S+_$/.test(url) && !url.includes('/')) url = ctx.targets.get(norm(url.slice(0, -1)));
  return url ? address(url.replace(/\s+/g, '')) : null;
}

function reference(inner, ctx) {
  const a = EMBEDDED.exec(inner);
  const label = a ? a[1] || a[2] : inner;
  const href = !a ? target(ctx, inner) : a[2].endsWith('_') ? target(ctx, a[2].slice(0, -1)) : address(a[2].replace(/\s+/g, ''));
  return href ? [{ type: 'link', href, children: [text(label)] }] : [text(label)];
}

function role(name, body, ctx) {
  const r = name.toLowerCase();
  const a = EMBEDDED.exec(body);
  if (r === 'ref') {
    const label = (a ? a[2] : body).trim();
    const node = { type: 'link', href: `#${idOf(label)}`, children: [text(a ? a[1] : label)] };
    if (!a) ctx.refs.push({ node, label });
    return [node];
  }
  if (['code', 'literal', 'samp', 'file', 'kbd'].includes(r)) return [{ type: 'code', value: body }];
  if (r === 'strong') return [{ type: 'strong', children: [text(body)] }];
  if (r === 'emphasis' || r === 'title-reference') return [{ type: 'em', children: [text(body)] }];
  notice(ctx, `the :${r}: role`, ctx.line);
  const words = a ? a[1] : body.startsWith('~') ? body.slice(1).split('.').at(-1) : body.replace(/^!/, '');
  return [text(words)];
}

const para = (lines, ctx) => {
  if (!lines.length) return [];
  ctx.line = lines[0].n;
  const content = inline(lines.map((l) => l.s.trim()).join(' '), ctx);
  return content.length ? [{ type: 'paragraph', content }] : [];
};

// ── tables ──────────────────────────────────────────────────────────────

function table(head, rows, ctx) {
  const cells = (row) => row.map((c) => inline(c.filter(Boolean).join(' '), ctx));
  return head ? { type: 'table', head: cells(head), rows: rows.map(cells) } : { type: 'table', rows: rows.map(cells) };
}

function gridTable(lines, ctx) {
  const cuts = [...lines[0].s.trimEnd()].flatMap((c, j) => (c === '+' ? [j] : []));
  const rows = [];
  let row = null;
  let headEnd = 0;
  for (const { s } of lines.slice(1)) {
    if (s.startsWith('+')) {
      if (row) rows.push(row);
      row = null;
      if (s.includes('=')) headEnd = rows.length;
      continue;
    }
    row ??= cuts.slice(1).map(() => []);
    cuts.slice(1).forEach((end, j) => row[j].push(s.slice(cuts[j] + 1, end).replace(/^\s*\|?|\|?\s*$/g, '').trim()));
  }
  if (row) rows.push(row);
  const head = headEnd ? rows.slice(0, headEnd).reduce((a, r) => a.map((c, j) => [...c, ...r[j]])) : null;
  return table(head, rows.slice(headEnd), ctx);
}

function simpleTable(lines, ctx) {
  const starts = [...lines[0].s.matchAll(/=+/g)].map((m) => m.index);
  const parts = [[]];
  for (const l of lines.slice(1)) {
    if (SIMPLE.test(l.s)) parts.push([]);
    else if (!/^[-\s]+$/.test(l.s) || blank(l.s)) parts.at(-1).push(l.s);
  }
  const rowsOf = (part) => {
    const rows = [];
    for (const s of part) {
      if (blank(s)) continue;
      const cells = starts.map((st, j) => s.slice(st, starts[j + 1]).trim());
      if (cells[0] === '' && rows.length) rows.at(-1).forEach((c, j) => c.push(cells[j]));
      else rows.push(cells.map((c) => [c]));
    }
    return rows;
  };
  const hasHead = parts.length > 2;
  return table(hasHead ? rowsOf(parts[0])[0] ?? null : null, rowsOf(parts[hasHead ? 1 : 0]), ctx);
}

// ── directives ──────────────────────────────────────────────────────────

/** A directive's body as { options, content }: its leading :name: value lines, then its lines. */
function body(lines) {
  const options = {};
  let i = 0;
  for (let m; i < lines.length && (m = OPTION.exec(lines[i].s)); i++) options[m[1].toLowerCase()] = (m[2] ?? '').trim();
  while (i < lines.length && blank(lines[i].s)) i++;
  return { options, content: lines.slice(i) };
}

function image(src, options) {
  const href = address(src.trim());
  if (!href || !src.trim()) return null;
  const img = { type: 'image', src: href };
  if (options.alt) img.alt = options.alt;
  for (const key of ['width', 'height']) {
    const v = options[key];
    if (v) img[key] = /^\d{1,6}(?:px)?$/.test(v) ? Number.parseInt(v, 10) : v;
  }
  return img;
}

function directive(name, arg, lines, n, ctx) {
  const d = name.toLowerCase();
  const { options, content } = body(lines);
  if (CODE.has(d)) {
    const value = content.map((l) => l.s).join('\n');
    const lang = arg.trim().split(/\s+/)[0];
    return blank(value) ? [] : [lang ? { type: 'code', value, lang } : { type: 'code', value }];
  }
  if (ADMONITIONS.has(d) || d === 'admonition') {
    const lead = d === 'admonition' || blank(arg) ? [] : [{ s: arg.trim(), n }, ...(blank(lines[0]?.s ?? 'x') ? [{ s: '', n }] : [])];
    const inner = blocks([...lead, ...content], ctx);
    const first = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    const callout = { type: 'callout', tone: toneOf(d === 'admonition' ? 'note' : d), ...(d === 'admonition' && arg.trim() ? { title: arg.trim() } : {}), content: first };
    return [inner.length ? { ...callout, slots: { body: inner } } : callout];
  }
  if (d === 'image' || d === 'figure') {
    const img = image(arg, options);
    const inner = blocks(content, ctx);
    if (!img) return inner;
    if (d === 'image') return [img];
    const caption = inner[0]?.type === 'paragraph' ? plain(inner.shift().content) : '';
    return [{ type: 'figure', child: img, ...(caption ? { caption } : {}) }, ...inner];
  }
  if (d === 'highlight') {
    ctx.lang = arg.trim() || undefined;
    return [];
  }
  notice(ctx, `the ${d} directive`, n);
  const words = [arg, ...content.map((l) => l.s)].map((s) => s.trim()).filter(Boolean).join('\n');
  return words ? [{ type: 'paragraph', content: [text(words)] }] : [];
}

// ── blocks ──────────────────────────────────────────────────────────────

const marker = (s) => {
  const b = BULLET.exec(s);
  if (b) return { key: s[0], width: b[0].length };
  const e = ENUM.exec(s);
  return e && { key: e[1] !== undefined ? '()' : e[3], width: e[0].length, num: e[1] ?? e[2] };
};

function list(lines, i, first, ctx) {
  const items = [];
  while (i < lines.length) {
    let j = i;
    while (j < lines.length && blank(lines[j].s)) j++;
    const m = j < lines.length && ind(lines[j].s) === 0 ? marker(lines[j].s) : null;
    if (!m || m.key !== first.key) break;
    const [rest, next] = take(lines, j + 1, 1);
    const k = m.width === lines[j].s.length && rest.length ? ind(rest.find((l) => !blank(l.s))?.s ?? '') : m.width;
    const inner = blocks([{ s: lines[j].s.slice(m.width), n: lines[j].n }, ...rest.map((l) => ({ s: l.s.slice(Math.min(k, ind(l.s))), n: l.n }))], ctx);
    const content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    items.push(inner.length ? { content, children: inner } : content);
    i = next;
  }
  const ordered = first.key !== '-' && first.key !== '*' && first.key !== '+' && first.key !== '•';
  const block = { type: 'list', ordered, items };
  if (ordered && /^\d+$/.test(first.num) && Number(first.num) !== 1) block.start = Number(first.num);
  return [block, i];
}

function blocks(lines, ctx) {
  // Past LIMIT nested bodies (indents, items, directives) the words stay as one paragraph.
  if (ctx.depth >= LIMIT) return para(lines.filter((l) => !blank(l.s)), ctx);
  const out = [];
  const top = ctx.depth === 0;
  ctx.depth++;
  const push = (list) => {
    for (const b of list) {
      if (ctx.label !== undefined && !ctx.ids.has(idOf(ctx.label))) {
        b.id = idOf(ctx.label);
        ctx.ids.set(b.id, b);
      }
      ctx.label = undefined;
      out.push(b);
    }
  };
  let i = 0;
  while (i < lines.length) {
    const { s, n } = lines[i];
    if (blank(s)) {
      i++;
      continue;
    }
    if (top) ctx.at = out.length;
    const next = lines[i + 1]?.s ?? '';
    const heading = (title, style) => {
      if (!ctx.styles.includes(style)) ctx.styles.push(style);
      ctx.line = n;
      const h = { type: 'heading', level: Math.min(6, ctx.styles.indexOf(style) + 1), content: inline(title, ctx) };
      ctx.headings.push({ h, style });
      push([h]);
    };
    const long = (adorn, title) => adorn.trim().length >= Math.min(3, title.trim().length);
    if (ind(s) > 0) {
      const [inner, j] = take(lines, i, 1);
      push(blocks(dedent(inner), ctx));
      i = j;
    } else if (ADORN.test(s) && i + 2 < lines.length && !blank(next) && lines[i + 2].s.trimEnd() === s.trimEnd() && long(s, next)) {
      heading(next.trim(), `o${s[0]}`);
      i += 3;
    } else if (ADORN.test(next) && !ADORN.test(s) && long(next, s)) {
      heading(s.trim(), `u${next[0]}`);
      i += 2;
    } else if (ADORN.test(s) && s.trim().length >= 4 && blank(next)) {
      push([{ type: 'divider' }]);
      i++;
    } else if (GRID.test(s) || SIMPLE.test(s)) {
      let j = i;
      while (j < lines.length && !blank(lines[j].s)) j++;
      ctx.line = n;
      push([(GRID.test(s) ? gridTable : simpleTable)(lines.slice(i, j), ctx)]);
      i = j;
    } else if (/^\.\.(?:[ \t]|$)/.test(s)) {
      const [inner, j] = take(lines, i + 1, 1);
      i = j;
      const t = TARGET.exec(s);
      const d = DIRECTIVE.exec(s);
      if (t && !(t[2] ?? '').trim() && !inner.length) ctx.label = norm(t[1]);
      else if (d) push(directive(d[1], d[2] ?? '', inner.length ? dedent(inner) : [], n, ctx));
      else if (/^\.\.[ \t]+\|/.test(s)) notice(ctx, 'substitution', n);
      else if (/^\.\.[ \t]+\[/.test(s)) {
        notice(ctx, 'a footnote', n);
        push(para([{ s: s.slice(2).trim(), n }, ...inner], ctx));
      }
    } else if (marker(s)) {
      const [block, j] = list(lines, i, marker(s), ctx);
      push([block]);
      i = j;
    } else if (FIELD.test(s) && top && !out.some((b) => b.type !== 'heading')) {
      const m = FIELD.exec(s);
      const [inner, j] = take(lines, i + 1, 1);
      ctx.meta[m[1].trim()] = [m[2] ?? '', ...inner.map((l) => l.s)].map((x) => x.trim()).filter(Boolean).join(' ');
      i = j;
    } else {
      let j = i;
      while (j < lines.length && !blank(lines[j].s) && ind(lines[j].s) === 0) j++;
      const run = lines.slice(i, j);
      const last = run.at(-1);
      const literal = /::\s*$/.test(last.s);
      if (literal) last.s = /(^|\s)::\s*$/.test(last.s) ? last.s.replace(/\s*::\s*$/, '') : last.s.replace(/::\s*$/, ':');
      push(para(run.filter((l) => !blank(l.s)), ctx));
      i = j;
      let k = j;
      while (k < lines.length && blank(lines[k].s)) k++;
      if (literal && k < lines.length && ind(lines[k].s) > 0) {
        const [inner, after] = take(lines, k, 1);
        const value = dedent(inner).map((l) => l.s).join('\n');
        push([ctx.lang ? { type: 'code', value, lang: ctx.lang } : { type: 'code', value }]);
        i = after;
      }
    }
  }
  ctx.depth--;
  return out;
}

/**
 * reStructuredText as { doc, notices }: doc { title?, meta?, blocks } that passes validate. `title`
 * is a lone first section title (one whose underline no other title uses); `meta` a field list at
 * the top. Each kind of directive, role or substitution not read gives one rst_kept_as_text notice
 * { code, kind, path, line, fix } and keeps its words. Never throws.
 */
export function fromRst(source) {
  const lines = str(source).replace(/\r\n?/g, '\n').replace(/\t/g, '        ').split('\n').map((s, k) => ({ s: s.trimEnd(), n: k + 1 }));
  const ctx = { notices: [], kinds: new Set(), targets: new Map(), refs: [], ids: new Map(), styles: [], headings: [], meta: {}, depth: 0, at: 0, line: 1 };
  for (const { s } of lines) {
    const t = TARGET.exec(s.trim());
    if (t && (t[2] ?? '').trim()) ctx.targets.set(norm(t[1]), t[2].trim());
  }
  const blocksOut = blocks(lines, ctx);
  for (const { node, label } of ctx.refs) {
    const b = ctx.ids.get(idOf(label));
    const words = b?.type === 'heading' ? plain(b.content) : b?.type === 'figure' ? b.caption : '';
    if (words) node.children = [text(words)];
  }
  const first = blocksOut[0];
  const lone = first?.type === 'heading' && ctx.headings[0]?.h === first && ctx.headings.filter((x) => x.style === ctx.headings[0].style).length === 1;
  const title = lone ? plain(first.content).trim() : '';
  if (title) blocksOut.shift();
  const doc = { ...(title ? { title } : {}), ...(Object.keys(ctx.meta).length ? { meta: ctx.meta } : {}), blocks: blocksOut };
  const notices = ctx.notices.map(({ at, ...n }) => ({ code: n.code, kind: n.kind, path: `/blocks/${Math.max(0, at - (title && at > 0 ? 1 : 0))}`, line: n.line, fix: n.fix }));
  return { doc, notices };
}
