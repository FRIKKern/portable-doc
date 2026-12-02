// SPDX-License-Identifier: Apache-2.0
// fromRst: a reStructuredText file (a Sphinx or docutils page) as a doc. The common subset:
//   Title / ===== (and overlined)          sections, levels in the order their adornments are first seen;
//                                          the first title, when no other uses its adornment, the doc's title
//   - * + items, 1. #. (1) items           lists nested by indent; #. numbered on, a first number kept as start
//   para::  then an indented block         code; .. code-block:: lang and .. code:: lang code with that lang
//   +---+ grid and ===  === simple tables  a table, the rows above +===+ (or between the first two rules) its head
//   .. note:: tip warning danger …         callouts with the tones > [!type] uses; .. admonition:: Title titled
//   .. image:: / .. figure::               an image with :alt:, :width:, :height:; a figure's caption its first paragraph
//   **b** *i* ``code`` `words <url>`_      marks and links; `name`_ and name_ through .. _name: url targets
//   .. _label: before a section            its id; :ref:`label` a #label link with the section's words
//   :field: value at the top               meta (language as lang)
// Any other directive, role or |substitution| keeps its words, with one notice per kind; comments are dropped.

import { toneOf } from './admonition-import.js';
import { safeUrl } from './util.js';

const ADORN = /^([!-/:-@[-`{-~])\1{2,}[ \t]*$/;
const BULLET = /^( *)([-*+•])(?: +(.*))?$/;
const ENUM = /^( *)(?:(\d+|#)[.)]|\((\d+|#)\))(?: +(.*))?$/;
const MARKUP = /^( *)\.\.(?: +(.*))?$/;
const DIRECTIVE = /^([\w:+-]+?)::(?:[ \t]+(.*))?$/;
const OPTION = /^:([\w-]+):(?:[ \t]+(.*))?$/;
const GRID = /^ *\+(?:[-=]+\+)+ *$/;
const SIMPLE = /^ *=+(?: +=+)+ *$/;
const CALLOUTS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);

const blank = (l) => l === undefined || /^[ \t]*$/.test(l);
const indentOf = (l) => /^ */.exec(l)[0].length;
const text = (value) => ({ type: 'text', value });
const plain = (nodes) => nodes.map((n) => n.value ?? plain(n.children ?? [])).join('');
// A bare relative path (img/plot.png) as ./img/plot.png, as the doc's links are written.
const address = (u) => (/^(?:[a-z][\w+.-]*:|#|\?|\/|\.\.?\/)/i.test(u) ? u : `./${u}`);
const size = (v) => (/^\d+$/.test(v) ? Number(v) : v);

// Lines `from` on that are blank or indented past `col`, dedented by `cut` (else their least
// indent); trailing blanks dropped. { body, next }.
function indented(lines, from, col, cut) {
  let end = from;
  for (let k = from; k < lines.length && (blank(lines[k]) || indentOf(lines[k]) > col); k++) end = k + 1;
  while (end > from && blank(lines[end - 1])) end--;
  const raw = lines.slice(from, end);
  let least = cut ?? Infinity;
  if (cut === undefined) for (const l of raw) if (!blank(l)) least = Math.min(least, indentOf(l));
  return { body: raw.map((l) => (blank(l) ? '' : l.slice(Math.min(least, indentOf(l))))), next: end };
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

/* ── inline ── */

const START = /[\s'"(\[{<\-/:]/;
const END = /^(?:$|[\s'")\]}>\-/:.,;!?\\_])/;

// The end of an inline markup run opened at `from` by `open`, closed by `close`: -1 when none.
function closer(s, from, close) {
  for (let j = s.indexOf(close, from); j !== -1; j = s.indexOf(close, j + 1)) {
    if (j > from && !/\s/.test(s[j - 1]) && END.test(s.slice(j + close.length))) return j;
  }
  return -1;
}

function rstInline(s, ctx) {
  const out = [];
  let words = '';
  const flush = () => {
    if (words) out.push(text(words));
    words = '';
  };
  const link = (href, children) => {
    const safe = safeUrl(address(href));
    if (safe === null) for (const c of children) out.push(c);
    else out.push({ type: 'link', href: safe, children });
  };
  for (let i = 0; i < s.length;) {
    const rest = s.slice(i);
    if (s[i] === '\\' && i + 1 < s.length) {
      words += s[i + 1];
      i += 2;
      continue;
    }
    const opens = i === 0 || START.test(s[i - 1]);
    const role = opens && /^:([\w:+-]+):`/.exec(rest);
    const tick = opens && (role || rest.startsWith('`')) ? closer(s, i + (role ? role[0].length : 1), '`') : -1;
    if (rest.startsWith('``') && opens) {
      const j = closer(s, i + 2, '``');
      if (j !== -1) {
        flush();
        out.push({ type: 'code', value: s.slice(i + 2, j) });
        i = j + 2;
        continue;
      }
    }
    if (tick !== -1) {
      flush();
      const inner = s.slice(i + (role ? role[0].length : 1), tick);
      const shown = /^(.*?)\s*<([^<>]+)>$/s.exec(inner);
      let after = tick + 1;
      if (role) {
        const name = role[1];
        if (name === 'ref') {
          const node = { type: 'link', href: `#${(shown?.[2] ?? inner).trim().toLowerCase()}`, children: shown ? [text(shown[1])] : [] };
          ctx.refs.push(node);
          out.push(node);
        } else if (name === 'code' || name === 'literal') out.push({ type: 'code', value: inner });
        else if (name === 'strong' || name === 'emphasis') out.push({ type: name === 'strong' ? 'strong' : 'em', children: [text(inner)] });
        else {
          out.push(text(shown ? shown[1] : inner));
          ctx.notice('rst_role_kept_as_text', name, `:${name}: has no doc mark; its words are kept`);
        }
      } else if (s[after] === '_') {
        after += s[after + 1] === '_' ? 2 : 1;
        const target = shown ? shown[2].replace(/\s+/g, '') : ctx.targets.get(inner.toLowerCase());
        const href = target?.endsWith('_') ? ctx.targets.get(target.slice(0, -1).toLowerCase()) : target;
        const label = [text(shown ? shown[1] || shown[2] : inner)];
        if (href) link(href, label);
        else out.push(label[0]);
      } else {
        out.push(text(inner));
        ctx.notice('rst_role_kept_as_text', 'default', '`text` has no role; its words are kept');
      }
      i = after;
      continue;
    }
    const mark = opens && /^\*\*?(?=\S)/.exec(rest)?.[0];
    const j = mark ? closer(s, i + mark.length, mark) : -1;
    if (j !== -1) {
      flush();
      out.push({ type: mark.length === 2 ? 'strong' : 'em', children: rstInline(s.slice(i + mark.length, j), ctx) });
      i = j + mark.length;
      continue;
    }
    const ref = opens && /^([A-Za-z0-9][\w.+-]*?)__?(?=$|[\s'")\].,;:!?])/.exec(rest);
    if (ref && ctx.targets.has(ref[1].toLowerCase())) {
      flush();
      link(ctx.targets.get(ref[1].toLowerCase()), [text(ref[1])]);
      i += ref[0].length;
      continue;
    }
    const sub = opens && /^\|([^|\s](?:[^|]*[^|\s])?)\|(?=$|[\s'")\].,;:!?_])/.exec(rest);
    if (sub) ctx.notice('rst_substitution_kept_as_text', 'substitution', `|${sub[1]}| is not replaced; its words are kept`);
    words += s[i];
    i += 1;
  }
  flush();
  return merge(out);
}

/* ── tables ── */

const cellsAt = (line, cuts) => cuts.map(([a, b]) => line.slice(a, b).trim());

// A grid table's lines as { head?, rows } of cell texts; columns from the first border's + signs.
function gridTable(rows) {
  const plus = [...rows[0].matchAll(/\+/g)].map((m) => m.index);
  const cuts = plus.slice(0, -1).map((p, k) => [p + 1, plus[k + 1]]);
  const out = [];
  let head = -1;
  let cur = null;
  for (const line of rows.slice(1)) {
    if (/^ *\+/.test(line)) {
      if (cur) out.push(cur.map((c) => c.join(' ').trim()));
      cur = null;
      if (/^ *\+=/.test(line)) head = out.length;
      continue;
    }
    cur ??= cuts.map(() => []);
    cellsAt(line.replace(/\|/g, ' '), cuts).forEach((c, k) => c && cur[k].push(c));
  }
  return head > 0 ? { head: out.slice(0, head).reduce((a, r) => a.map((c, k) => `${c} ${r[k]}`.trim())), rows: out.slice(head) } : { rows: out };
}

// A simple table's lines (rules included): columns from the first rule; a row whose first column
// is blank continues the one above; the rows between the first two of three rules are its head.
function simpleTable(rows) {
  const spans = [...rows[0].matchAll(/=+/g)].map((m) => [m.index, m.index + m[0].length]);
  const cuts = spans.map(([a], k) => [a, k + 1 < spans.length ? spans[k + 1][0] : Infinity]);
  const parts = [[]];
  for (const line of rows.slice(1, -1)) {
    if (SIMPLE.test(line)) parts.push([]);
    else if (!blank(line) && !/^[ -]+$/.test(line)) {
      const cells = cellsAt(line, cuts);
      const part = parts.at(-1);
      if (cells[0] === '' && part.length) part.at(-1).forEach((c, k) => (part.at(-1)[k] = `${c} ${cells[k]}`.trim()));
      else part.push(cells);
    }
  }
  return parts.length > 1 && parts[0].length ? { head: parts[0][0], rows: [...parts[0].slice(1), ...parts.slice(1).flat()] } : { rows: parts.flat() };
}

/* ── blocks ── */

// A body read as blocks: its first paragraph's words as `content`, the rest as `more`.
function lead(blocks) {
  const content = blocks[0]?.type === 'paragraph' ? blocks.shift().content : [];
  return { content, more: blocks };
}

function directive(name, arg, body, ctx, line, at) {
  const opts = {};
  let k = 0;
  for (let m; k < body.length && (m = OPTION.exec(body[k])); k++) opts[m[1].toLowerCase()] = (m[2] ?? '').trim();
  const content = body.slice(k);
  const sub = (lines, path) => readBlocks(lines, line + k + 1, path, ctx);
  if (CODE.has(name)) {
    while (blank(content[0]) && content.length) content.shift();
    return [{ type: 'code', value: content.join('\n'), ...(arg ? { lang: arg.trim() } : {}) }];
  }
  if (CALLOUTS.has(name) || name === 'admonition') {
    const word = { attention: 'warning', hint: 'tip' }[name] ?? name;
    const own = name === 'admonition' ? content : [...(arg ? [arg] : []), ...content];
    const { content: words, more } = lead(sub(own, (n) => `${at}/slots/body/${n}`));
    const title = name === 'admonition' && arg ? { title: arg.trim() } : {};
    return [{ type: 'callout', tone: name === 'admonition' ? 'info' : toneOf(word), ...title, content: words, ...(more.length ? { slots: { body: more } } : {}) }];
  }
  if (name === 'image' || name === 'figure') {
    const src = arg.trim() ? safeUrl(address(arg.trim())) : null;
    const image = src === null ? null : { type: 'image', src, ...(opts.alt ? { alt: opts.alt } : {}), ...(opts.width ? { width: size(opts.width) } : {}), ...(opts.height ? { height: size(opts.height) } : {}) };
    if (name === 'image') return image ? [image] : [];
    const { content: words, more } = lead(sub(content, (n) => `${at}/${n}`));
    const caption = plain(words);
    return [...(image ? [{ type: 'figure', child: image, ...(caption ? { caption } : {}) }] : []), ...more];
  }
  ctx.notice('rst_directive_kept_as_text', name, `.. ${name}:: has no doc block; its words are kept as text`);
  const said = { type: 'paragraph', content: [text(`.. ${name}::${arg ? ` ${arg.trim()}` : ''}`)] };
  return [said, ...sub(content, (n) => at.replace(/\d+$/, (d) => String(Number(d) + 1 + n)))];
}

/** The list starting at lines[i]: { block, next }. Each item's body (its text's column on) read as blocks. */
function readList(lines, i, first, at, ctx) {
  const kind = (l) => (BULLET.test(l) ? 'bullet' : ENUM.test(l) ? 'enum' : null);
  const want = kind(lines[i]);
  const col = indentOf(lines[i]);
  const items = [];
  let start;
  while (i < lines.length && kind(lines[i]) === want && indentOf(lines[i]) === col) {
    const m = want === 'bullet' ? BULLET.exec(lines[i]) : ENUM.exec(lines[i]);
    const words = want === 'bullet' ? m[3] : m[4];
    const num = want === 'enum' ? (m[2] ?? m[3]) : null;
    if (!items.length && num && num !== '#' && num !== '1') start = Number(num);
    const textCol = words === undefined ? col + 2 : lines[i].length - words.length;
    const { body, next } = indented(lines, i + 1, col, textCol);
    const n = items.length;
    const kids = readBlocks([words ?? '', ...body], first + i, (k) => `${at}/items/${n}/children/${k - 1}`, ctx);
    const { content, more } = lead(kids);
    items.push(more.length ? { content, children: more } : content);
    i = next;
    while (blank(lines[i]) && i < lines.length) i++;
  }
  return { block: { type: 'list', ordered: want === 'enum', ...(start !== undefined ? { start } : {}), items }, next: i };
}

function readBlocks(lines, first, at, ctx) {
  const blocks = [];
  let label = null;
  let i = 0;
  const push = (bs) => {
    for (const b of Array.isArray(bs) ? bs : [bs]) {
      if (label && b.type === 'heading') b.id = label;
      label = null;
      blocks.push(b);
    }
  };
  while (i < lines.length) {
    const line = lines[i];
    ctx.where = { path: at(blocks.length), line: first + i };
    if (blank(line)) {
      i++;
      continue;
    }
    const over = ADORN.test(line) && !blank(lines[i + 1]) && lines[i + 2]?.trim() === line.trim();
    if (over || (indentOf(line) === 0 && !ADORN.test(line) && ADORN.test(lines[i + 1] ?? ''))) {
      const words = (over ? lines[i + 1] : line).trim();
      const style = `${over ? 'o' : ''}${(over ? line : lines[i + 1]).trim()[0]}`;
      if (!ctx.styles.includes(style)) ctx.styles.push(style);
      ctx.headings.push({ style, path: at(blocks.length) });
      push({ type: 'heading', level: Math.min(ctx.styles.indexOf(style) + 1, 6), content: rstInline(words, ctx) });
      i += over ? 3 : 2;
      continue;
    }
    if (ADORN.test(line) && line.trim().length >= 4 && blank(lines[i + 1])) {
      push({ type: 'divider' });
      i++;
      continue;
    }
    const mk = MARKUP.exec(line);
    if (mk) {
      const col = mk[1].length;
      const head = mk[2] ?? '';
      const { body, next } = indented(lines, i + 1, col);
      const lbl = /^_([^:]+|`[^`]+`):[ \t]*$/.exec(head);
      const dir = DIRECTIVE.exec(head);
      if (lbl) label = lbl[1].replace(/`/g, '').trim().toLowerCase();
      else if (dir) push(directive(dir[1].toLowerCase(), dir[2] ?? '', body, ctx, first + i, at(blocks.length)));
      else if (/^\|[^|]+\|/.test(head) || /^\[[^\]]+\]/.test(head)) {
        const sub = head.startsWith('|');
        ctx.notice(sub ? 'rst_substitution_kept_as_text' : 'rst_footnote_kept_as_text', sub ? 'substitution' : 'footnote', sub ? 'a substitution is not replaced; its words are kept' : 'a footnote or citation is kept as text where it is written');
        push({ type: 'paragraph', content: rstInline([head, ...body].join(' ').replace(/\s+/g, ' ').trim(), ctx) });
      }
      i = next;
      continue;
    }
    if (GRID.test(line) || SIMPLE.test(line)) {
      const grid = GRID.test(line);
      let end = i + 1;
      if (grid) while (end < lines.length && /^ *[+|]/.test(lines[end])) end++;
      else {
        let rules = 1;
        for (; end < lines.length; end++) {
          if (SIMPLE.test(lines[end]) && ++rules >= 2 && blank(lines[end + 1])) break;
        }
        end = Math.min(end + 1, lines.length);
      }
      const t = (grid ? gridTable : simpleTable)(lines.slice(i, end));
      const cells = (row) => row.map((c) => rstInline(c, ctx));
      if (t.rows.length || t.head) push({ type: 'table', ...(t.head ? { head: cells(t.head) } : {}), rows: t.rows.map(cells) });
      i = end;
      continue;
    }
    if (BULLET.test(line) || ENUM.test(line)) {
      const { block, next } = readList(lines, i, first, at(blocks.length), ctx);
      push(block);
      i = next;
      continue;
    }
    if (indentOf(line) > 0) {
      // An indented block with no :: before it is a quote: its paragraphs one blockquote, anything else after it.
      const { body, next } = indented(lines, i, indentOf(line) - 1);
      const n = blocks.length;
      const inner = readBlocks(body, first + i, (k) => at(n + k), ctx);
      const words = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
      if (words.length) push({ type: 'blockquote', content: merge(words.flatMap((w, k) => (k ? [text(' '), ...w] : w))) });
      push(inner.filter((b) => b.type !== 'paragraph'));
      i = next;
      continue;
    }
    const words = [];
    for (; i < lines.length && !blank(lines[i]) && indentOf(lines[i]) === 0 && !(words.length && (BULLET.test(lines[i]) || ENUM.test(lines[i]))); i++) words.push(lines[i].trim());
    let para = words.join(' ');
    const literal = para.endsWith('::');
    if (literal) para = para === '::' ? '' : /\s::$/.test(para) ? para.slice(0, -3) : para.slice(0, -1);
    if (para) push({ type: 'paragraph', content: rstInline(para, ctx) });
    if (literal) {
      let k = i;
      while (blank(lines[k]) && k < lines.length) k++;
      if (k < lines.length && indentOf(lines[k]) > 0) {
        const { body, next } = indented(lines, k, 0);
        push({ type: 'code', value: body.join('\n') });
        i = next;
      }
    }
  }
  return blocks;
}

/**
 * A reStructuredText file's text as { doc, notices }: the doc { title?, meta?, blocks } and one
 * notice { code, path, line, fix } for the first of each kind of directive, role or substitution kept as text.
 */
export function fromRst(rst) {
  const lines = (typeof rst === 'string' ? rst : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '        ').split('\n');
  const notices = [];
  const seen = new Set();
  const ctx = {
    targets: new Map(),
    refs: [],
    styles: [],
    headings: [],
    where: { path: '/blocks/0', line: 1 },
    notice(code, kind, fix) {
      if (seen.has(`${code} ${kind}`)) return;
      seen.add(`${code} ${kind}`);
      notices.push({ code, ...ctx.where, fix });
    },
  };
  // Named hyperlink targets (.. _name: url) read first, so a reference before its target links.
  lines.forEach((l, k) => {
    const m = /^ *\.\. +_([^:`]+|`[^`]+`): +(\S.*)$/.exec(l);
    if (!m) return;
    lines[k] = '';
    ctx.targets.set(m[1].replace(/`/g, '').trim().toLowerCase(), m[2].replace(/\s+/g, ''));
  });
  // A field list as the first thing, or right after an opening title, is the doc's meta.
  const meta = {};
  let top = lines.findIndex((l) => !blank(l));
  if (top !== -1 && ADORN.test(lines[top]) && lines[top + 2]?.trim() === lines[top].trim()) top += 3;
  else if (top !== -1 && ADORN.test(lines[top + 1] ?? '') && !ADORN.test(lines[top])) top += 2;
  while (blank(lines[top]) && top < lines.length) top++;
  for (let m; top < lines.length && (m = OPTION.exec(lines[top])); top++) {
    const key = m[1].toLowerCase();
    if (m[2]?.trim()) meta[key === 'language' ? 'lang' : key] = m[2].trim();
    lines[top] = '';
  }
  const blocks = readBlocks(lines, 1, (k) => `/blocks/${k}`, ctx);
  // :ref:`label` with no words of its own shows its section's words.
  const ids = new Map(blocks.filter((b) => b.type === 'heading' && b.id).map((b) => [`#${b.id}`, b.content]));
  for (const r of ctx.refs) if (!r.children.length) r.children = structuredClone(ids.get(r.href) ?? [text(r.href.slice(1))]);
  const one = ctx.headings[0];
  const lone = one && one.path === '/blocks/0' && ctx.headings.filter((h) => h.style === one.style).length === 1;
  const title = lone ? plain(blocks[0].content).trim() : '';
  return { doc: { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }, notices };
}
