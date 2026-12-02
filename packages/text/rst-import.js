// SPDX-License-Identifier: Apache-2.0
// fromRst: a reStructuredText file, as Sphinx and docutils write it, as a doc. The common subset:
//   Title over ==== (and under an overline)   headings, levels in the order their styles are first seen;
//                                             a first title whose style is used once is the doc's title
//   :Field: value before the first block      the doc's meta
//   - * + and 1. #. (1)                       lists nested by indent; #. numbers itself, a first number is kept
//   text:: and .. code-block:: / code:: lang  code, its lang kept
//   +---+ grid and ===  === simple tables     tables, the rows above +===+ (the rows between the first
//                                             two borders of a simple one) the head
//   .. note:: tip, warning … admonition:: T   callouts with the tones > [!type] uses
//   **b** *i* ``c`` `words <url>`_ name_      marks and links; .. _name: url names a link's target
//   .. image:: / .. figure::                  an image, or a figure with its caption; :alt: and :width: kept
//   .. _label: and :ref:`label`               the next block's id and a #label link to it
// Any other directive, role or substitution keeps its words, one notice per kind; a comment is dropped.

import { toneOf } from './admonition-import.js';
import { MAX_DEPTH, safeImageUrl, safeUrl } from './util.js';

const ADORN = /^([!-/:-@[-`{-~])\1+[ \t]*$/;
const TARGET = /^\.\.[ \t]+_(`[^`]+`|[^:`]+):(?:[ \t]+(.*))?$/;
const SUBST = /^\.\.[ \t]+\|([^|]+)\|[ \t]+([\w:-]+)::[ \t]*(.*)$/;
const DIRECTIVE = /^\.\.[ \t]+([\w:+.-]+)::(?:[ \t]+(.*))?$/;
const OPTION = /^:([\w-]+):(?:[ \t]+(.*))?$/;
const FIELD = /^:([^:`\s][^:`]*):(?:[ \t]+(.*))?$/;
const BULLET = /^([-*+•])[ \t]+(\S.*)$/;
const ENUM = /^(?:(\d+|#)([.)])|\((\d+|#)\))[ \t]+(\S.*)$/;
const GRID = /^\+(?:[-=]+\+)+[ \t]*$/;
const BORDER = /^=+(?:[ \t]+=+)+[ \t]*$/;
const CALLOUTS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error', 'admonition']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);
const CODE_ROLES = new Set(['code', 'literal', 'kbd', 'file', 'samp', 'command', 'program', 'math']);

const blank = (l) => /^[ \t]*$/.test(l ?? '');
const indentOf = (l) => /^[ \t]*/.exec(l)[0].replace(/\t/g, '        ').length;
const text = (value) => ({ type: 'text', value });
const norm = (s) => s.trim().replace(/^`|`$/g, '').replace(/\s+/g, ' ').toLowerCase();
const slug = (s) => norm(s).replace(/ /g, '-');
const plain = (nodes) => nodes.map((n) => n.value ?? plain(n.children ?? [])).join('');
const size = (v) => (/^\d+(?:px)?$/.test(v) ? parseInt(v, 10) : v);

/** Lines from `from` that are blank or indented past `indent`: the index after the last non-blank one. */
function extent(lines, from, indent) {
  let last = from;
  for (let k = from; k < lines.length && (blank(lines[k]) || indentOf(lines[k]) > indent); k++) if (!blank(lines[k])) last = k + 1;
  return last;
}
function dedent(lines) {
  let cut = Infinity;
  for (const l of lines) if (!blank(l)) cut = Math.min(cut, indentOf(l));
  return lines.map((l) => (blank(l) ? '' : l.replace(/\t/g, '        ').slice(cut)));
}
const trimBlank = (ls) => ls.slice(ls.findIndex((l) => !blank(l)), ls.findLastIndex((l) => !blank(l)) + 1);

/** A section title at lines[i] (under an adornment, or between two): { words, style, next }, or null. */
function titleAt(lines, i) {
  const [a, b, c] = [lines[i], lines[i + 1], lines[i + 2]];
  const over = ADORN.exec(a);
  if (over && !blank(b) && c?.trimEnd() === a.trimEnd()) return { words: b.trim(), style: `${over[1]}/`, next: i + 3 };
  const under = ADORN.exec(b ?? '');
  if (over || !under || !/^\S/.test(a)) return null;
  return b.trimEnd().length >= Math.min(a.trim().length, 4) ? { words: a.trim(), style: under[1], next: i + 2 } : null;
}

/* ── inline ── */

const TOKEN = /``(.+?)``|\*\*(.+?)\*\*|\*([^*\s](?:.*?[^\s\\])?)\*|:([\w:+.-]+):`([^`]+)`|`([^`]+)`(__?)|`([^`]+)`|\|([^|\s][^|]*?)\|(?:__?)?|(?<![\w.+-])([A-Za-z0-9](?:[\w.+-]*[A-Za-z0-9])?)__?(?!\w)|\\([^])/g;
const BEFORE = /[\s\-:/'"<([{]/;
const AFTER = /[\s\-.,:;!?/'")\]}>\\]/;
const EMBEDDED = /^([^]*?)\s*<([^<>]+)>$/;

/** A notice once per `kind`, at the block the reader is on (c.here). */
function notice(c, code, kind, fix) {
  if (c.seen.has(`${code} ${kind}`)) return;
  c.seen.add(`${code} ${kind}`);
  c.notices.push({ code, ...c.here, fix });
}

function link(href, words) {
  const safe = safeUrl(href);
  return safe === null ? text(words) : { type: 'link', href: safe, children: [text(words)] };
}

function role(name, value, c) {
  const embedded = EMBEDDED.exec(value);
  if (name === 'ref') {
    const label = embedded ? embedded[2] : value;
    return link(`#${slug(label)}`, embedded?.[1] || (c.labels.get(norm(label)) ?? label.trim()));
  }
  if (CODE_ROLES.has(name)) return { type: 'code', value };
  if (name === 'emphasis' || name === 'strong') return { type: name === 'strong' ? 'strong' : 'em', children: [text(value)] };
  notice(c, 'rst_role_kept_as_text', name, `:${name}: has no doc form; its words are kept`);
  return text(embedded?.[1] || value);
}

/** One run of reStructuredText as inline nodes. */
export function rstInline(s, c) {
  const out = [];
  const add = (n) => (n.type === 'text' && out.at(-1)?.type === 'text' ? (out.at(-1).value += n.value) : n.value !== '' && out.push(n));
  let at = 0;
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(s)); ) {
    const end = m.index + m[0].length;
    const markup = m[10] === undefined && m[11] === undefined;
    if (markup && ((m.index > 0 && !BEFORE.test(s[m.index - 1])) || (end < s.length && !AFTER.test(s[end])))) {
      TOKEN.lastIndex = m.index + 1;
      continue;
    }
    add(text(s.slice(at, m.index)));
    at = end;
    if (m[1] !== undefined) add({ type: 'code', value: m[1] });
    else if (m[2] !== undefined) add({ type: 'strong', children: [text(m[2])] });
    else if (m[3] !== undefined) add({ type: 'em', children: [text(m[3])] });
    else if (m[4] !== undefined) add(role(m[4].toLowerCase(), m[5], c));
    else if (m[6] !== undefined) {
      const embedded = EMBEDDED.exec(m[6]);
      const target = embedded ? embedded[2].trim() : null;
      const href = target === null ? c.targets.get(norm(m[6])) : target.endsWith('_') ? c.targets.get(norm(target.slice(0, -1))) : target;
      add(href ? link(href, embedded?.[1] || target || m[6]) : text(embedded?.[1] || m[6]));
    } else if (m[8] !== undefined) add({ type: 'em', children: [text(m[8])] });
    else if (m[9] !== undefined) {
      if (c.subs.has(m[9])) add(text(c.subs.get(m[9])));
      else {
        notice(c, 'rst_substitution_kept_as_text', m[9], `|${m[9]}| is not a replace:: substitution; it is kept as written`);
        add(text(m[0]));
      }
    } else if (m[10] !== undefined) add(c.targets.has(norm(m[10])) ? link(c.targets.get(norm(m[10])), m[10]) : text(m[0]));
    else add(text(m[11] === ' ' ? '' : m[11]));
  }
  add(text(s.slice(at)));
  return out;
}

/* ── blocks ── */

/** A table's cells from a grid table's lines: { cells, head } (head whether a +===+ rule ends a head). */
function grid(rows) {
  const cuts = [...rows[0].matchAll(/\+/g)].map((m) => m.index);
  const cells = [];
  let row = null;
  let head = false;
  for (const l of rows.slice(1)) {
    if (/^\+[-=+]+[ \t]*$/.test(l)) {
      if (row) cells.push(row.map((parts) => parts.filter(Boolean).join(' ')));
      row = null;
      if (l.includes('=') && cells.length) head = true;
      continue;
    }
    row ??= cuts.slice(1).map(() => []);
    cuts.slice(1).forEach((end, k) => row[k].push(l.slice(cuts[k] + 1, end).trim()));
  }
  return { cells, head: head && cells.length > 1 };
}

/** A simple table at lines[i]: { cells, head, next } or null when no second border closes it. */
function simple(lines, i) {
  const starts = [...lines[i].matchAll(/=+/g)].map((m) => m.index);
  const borders = [i];
  for (let j = i + 1; j < lines.length && borders.length < 3; j++) {
    if (!BORDER.test(lines[j])) continue;
    borders.push(j);
    if (blank(lines[j + 1])) break;
  }
  if (borders.length < 2) return null;
  const cells = [];
  const rowsOf = (from, to) => {
    const top = cells.length;
    for (const l of lines.slice(from, to)) {
      if (blank(l) || /^-+(?:[ \t]+-+)*[ \t]*$/.test(l)) continue;
      const row = starts.map((s, k) => l.slice(s, starts[k + 1] ?? Infinity).trim());
      if (row[0] === '' && cells.length > top) cells.at(-1).forEach((_, k) => row[k] && (cells.at(-1)[k] += ` ${row[k]}`));
      else cells.push(row);
    }
  };
  const head = borders.length === 3;
  if (head) rowsOf(borders[0] + 1, borders[1]);
  const top = cells.length;
  rowsOf(borders.at(-2) + 1, borders.at(-1));
  return { cells, head: head && top === 1, next: borders.at(-1) + 1 };
}

/**
 * reStructuredText lines as blocks. `first` is the 1-based line of lines[0], `at(k)` the path of
 * the k-th block read here; `c` holds the notices, link targets, labels, substitutions and meta.
 */
function readBlocks(lines, first, at, c, depth = 0) {
  const blocks = [];
  let label = null;
  const push = (b) => {
    const id = label && !c.ids.has(slug(label)) ? slug(label) : null;
    if (id) c.ids.add(id);
    label = null;
    if (id) b.id = id;
    blocks.push(b);
  };
  const words = (s, i) => {
    c.here = { path: at(blocks.length), line: first + i };
    return rstInline(s, c);
  };
  const inner = (ls, i, path) => readBlocks(ls, first + i, path, c, depth + 1);
  // Each level read here can hold a list, its item and the item's children: three of the doc's.
  if (depth * 3 > MAX_DEPTH) {
    c.here = { path: at(0), line: first };
    notice(c, 'rst_nesting_kept_as_text', 'nesting', `blocks nest past ${MAX_DEPTH} levels; the deepest are kept as their words`);
    const all = lines.map((l) => l.trim()).filter(Boolean).join(' ');
    return all ? [{ type: 'paragraph', content: [text(all)] }] : [];
  }
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      i++;
      continue;
    }
    if (indentOf(line) > 0) {
      // A block quote: its paragraphs one blockquote, any other block after it.
      const end = extent(lines, i, 0);
      const n = blocks.length;
      const got = inner(dedent(lines.slice(i, end)), i, (k) => at(n + k));
      const paras = got.filter((b) => b.type === 'paragraph').map((b) => b.content);
      if (paras.length) push({ type: 'blockquote', content: paras.flatMap((w, k) => (k ? [text(' '), ...w] : w)) });
      for (const b of got) if (b.type !== 'paragraph') blocks.push(b);
      i = end;
      continue;
    }
    const title = titleAt(lines, i);
    if (title) {
      const h = { type: 'heading', level: 1, style: title.style, content: words(title.words, i) };
      c.headings.push(h);
      push(h);
      i = title.next;
      continue;
    }
    if (ADORN.test(line) && line.trim().length >= 4 && blank(lines[i + 1])) {
      push({ type: 'divider' });
      i++;
      continue;
    }
    if (GRID.test(line)) {
      const from = i;
      while (i < lines.length && /^[+|]/.test(lines[i])) i++;
      const { cells, head } = grid(lines.slice(from, i));
      const row = (r) => r.map((cell) => words(cell, from));
      if (cells.length) push({ type: 'table', ...(head ? { head: row(cells[0]) } : {}), rows: cells.slice(head ? 1 : 0).map(row) });
      continue;
    }
    const table = BORDER.test(line) ? simple(lines, i) : null;
    if (table) {
      const row = (r) => r.map((cell) => words(cell, i));
      if (table.cells.length) push({ type: 'table', ...(table.head ? { head: row(table.cells[0]) } : {}), rows: table.cells.slice(table.head ? 1 : 0).map(row) });
      i = table.next;
      continue;
    }
    if (/^\.\.(?:[ \t]|$)/.test(line)) {
      const end = extent(lines, i + 1, 0);
      const body = lines.slice(i + 1, end);
      const target = TARGET.exec(line);
      const directive = !target && !SUBST.test(line) && DIRECTIVE.exec(line);
      if (target && !target[2]?.trim() && !body.length) label = norm(target[1]);
      else if (directive) directive_(directive[1].toLowerCase(), (directive[2] ?? '').trim(), body.length ? dedent(body) : [], i);
      i = end;
      continue;
    }
    if (FIELD.test(line) && depth === 0 && blocks.every((b) => b.type === 'heading') && blocks.length < 2) {
      while (i < lines.length && FIELD.test(lines[i])) {
        const [, key, value = ''] = FIELD.exec(lines[i]);
        const end = extent(lines, i + 1, 0);
        c.meta[key.trim().toLowerCase()] = [value, ...lines.slice(i + 1, end)].map((l) => l.trim()).filter(Boolean).join(' ');
        i = end;
      }
      continue;
    }
    const bullet = BULLET.exec(line);
    const enumerated = ENUM.exec(line);
    if (bullet || enumerated) {
      const kind = (l) => (bullet ? BULLET.exec(l)?.[1] === bullet[1] : ENUM.exec(l) && ENUM.exec(l)[2] === enumerated[2] && /^\(/.test(l) === /^\(/.test(line));
      const n = blocks.length;
      const items = [];
      let next = i;
      while (next < lines.length && kind(lines[next])) {
        const m = bullet ? BULLET.exec(lines[next]) : ENUM.exec(lines[next]);
        const rest = m[bullet ? 2 : 4];
        const end = extent(lines, next + 1, 0);
        const own = dedent([' '.repeat(lines[next].length - rest.length) + rest, ...lines.slice(next + 1, end)]);
        const got = inner(own, next, () => at(n));
        const content = got[0]?.type === 'paragraph' ? got.shift().content : [];
        items.push(got.length ? { content, children: got } : content);
        next = end;
        while (blank(lines[next]) && next < lines.length) next++;
      }
      const number = enumerated?.[1] ?? enumerated?.[3];
      const start = number && number !== '#' ? parseInt(number, 10) : 1;
      push({ type: 'list', ordered: !bullet, ...(start !== 1 ? { start } : {}), items });
      i = next;
      continue;
    }
    if (FIELD.test(line)) {
      c.here = { path: at(blocks.length), line: first + i };
      notice(c, 'rst_field_list_kept_as_text', 'field', 'a field list past the top of the file has no doc form; its words are kept');
    }
    const para = [];
    // Inside a list item or a directive, a list may follow its first line with no blank line between.
    for (; i < lines.length && !blank(lines[i]) && !(para.length && depth && (BULLET.test(lines[i]) || ENUM.test(lines[i]))); i++) para.push(lines[i].trim());
    let words_ = para.join(' ');
    const literal = words_.endsWith('::');
    if (literal) words_ = /(?:^|\s)::$/.test(words_) ? words_.replace(/\s*::$/, '') : words_.slice(0, -1);
    if (words_) push({ type: 'paragraph', content: words(words_, i - para.length) });
    if (literal) {
      let j = i;
      while (j < lines.length && blank(lines[j])) j++;
      if (j < lines.length && indentOf(lines[j]) > 0) {
        i = extent(lines, j, 0);
        push({ type: 'code', value: dedent(lines.slice(j, i)).join('\n') });
      }
    }
  }
  return blocks;

  // A directive at lines[i] named `name`, its argument `arg` and its body dedented.
  function directive_(name, arg, body, i) {
    const opts = {};
    let k = 0;
    for (let m; k < body.length && (m = OPTION.exec(body[k])); k++) opts[m[1].toLowerCase()] = (m[2] ?? '').trim();
    const rest = body.slice(k);
    const n = blocks.length;
    if (CODE.has(name)) {
      const lang = arg.split(/\s+/)[0];
      return push({ type: 'code', value: trimBlank(rest).join('\n'), ...(lang ? { lang } : {}) });
    }
    if (CALLOUTS.has(name)) {
      const titled = name === 'admonition';
      const got = inner(!titled && arg ? [arg, ...rest] : rest, i + (!titled && arg ? 0 : 1 + k), (j) => `${at(n)}/slots/body/${j}`);
      const content = got[0]?.type === 'paragraph' ? got.shift().content : [];
      return push({ type: 'callout', tone: toneOf(titled ? 'note' : name), ...(titled && arg ? { title: arg } : {}), content, ...(got.length ? { slots: { body: got } } : {}) });
    }
    if (name === 'image' || name === 'figure') {
      const src = safeImageUrl(arg);
      const caption = name === 'figure' ? plain(words(trimBlank(rest).join('\n').split(/\n[ \t]*\n/)[0]?.replace(/\s+/g, ' ').trim() ?? '', i)) : '';
      const alt = opts.alt || caption;
      if (src === null) {
        notice(c, 'rst_image_address_refused', 'image', `the image address ${JSON.stringify(arg)} is not safe; its words are kept`);
        return alt && push({ type: 'paragraph', content: [text(alt)] });
      }
      const image = { type: 'image', src, ...(alt ? { alt } : {}), ...(opts.width ? { width: size(opts.width) } : {}), ...(opts.height ? { height: size(opts.height) } : {}) };
      return push(name === 'figure' ? { type: 'figure', child: image, ...(caption ? { caption } : {}) } : image);
    }
    c.here = { path: at(n), line: first + i };
    notice(c, 'rst_directive_kept_as_text', name, `.. ${name}:: has no doc block; its words are kept`);
    if (arg) push({ type: 'paragraph', content: words(arg, i) });
    for (const b of inner(rest, i + 1 + k, (j) => at(blocks.length + j))) blocks.push(b);
  }
}

/**
 * A reStructuredText file's text as { doc, notices }: the doc { title?, meta?, blocks } and one
 * notice { code, path, line, fix } for each kind of thing it kept as words.
 */
export function fromRst(rst) {
  const lines = (typeof rst === 'string' ? rst : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const c = { notices: [], seen: new Set(), targets: new Map(), labels: new Map(), subs: new Map(), ids: new Set(), meta: {}, headings: [], here: { path: '/blocks/0', line: 1 } };
  // Link targets, labels and substitutions first, so a reference before its target reads.
  lines.forEach((l, i) => {
    const sub = SUBST.exec(l);
    if (sub && sub[2] === 'replace') return c.subs.set(sub[1], sub[3].trim());
    const target = TARGET.exec(l);
    if (!target) return;
    if (target[2]?.trim()) return c.targets.set(norm(target[1]), target[2].trim());
    let k = i + 1;
    while (k < lines.length && (blank(lines[k]) || TARGET.test(lines[k]))) k++;
    const title = titleAt(lines, k);
    if (title) c.labels.set(norm(target[1]), title.words.replace(/[*`]/g, ''));
  });
  const blocks = readBlocks(lines, 1, (k) => `/blocks/${k}`, c);
  let title;
  const lone = blocks[0]?.type === 'heading' && c.headings.filter((h) => h.style === blocks[0].style).length === 1;
  if (lone) {
    title = plain(blocks.shift().content).trim();
    c.headings.shift();
    for (const n of c.notices) n.path = n.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${Math.max(k - 1, 0)}`);
  }
  const styles = [];
  for (const h of c.headings) {
    if (!styles.includes(h.style)) styles.push(h.style);
    h.level = Math.min(styles.indexOf(h.style) + 1, 6);
    delete h.style;
  }
  const doc = { ...(title ? { title } : {}), ...(Object.keys(c.meta).length ? { meta: c.meta } : {}), blocks };
  return { doc, notices: c.notices };
}
