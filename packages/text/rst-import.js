// SPDX-License-Identifier: Apache-2.0
// fromRst: a reStructuredText page (a Sphinx or docutils source) as a doc, its common subset read:
// section titles (levels in the order their adornments are first seen, a first lone title the doc's
// title), paragraphs, bullet and enumerated lists, literal blocks, code-block and code directives,
// simple and grid tables, admonitions as callouts, images and figures, .. _label: section ids and
// :ref: links, named hyperlink targets and a top field list as meta. Anything else keeps its words,
// with one rst_kept_as_text notice per kind. Never throws; the doc passes validate.

import { toneOf } from './admonition-import.js';
import { merge, text } from './from-markdown-inline.js';
import { safeUrl } from './util.js';

export const RST_KEPT_AS_TEXT = 'rst_kept_as_text';
const DEEPEST = 16; // body levels read as blocks; deeper bodies keep their words as one paragraph
const ADORN = /^([!-/:-@[-`{-~])\1+[ \t]*$/;
const BULLET = /^([-*+•])( +|$)/;
const ENUM = /^(?:(\d{1,9}|#)[.)]|\((\d{1,9}|#)\))( +|$)/;
const DIRECTIVE = /^\.\.[ \t]+([\w:+.-]+)::(?:[ \t]+(.*))?$/;
const LABEL = /^\.\.[ \t]+_([^:`]+|`[^`]+`):[ \t]*(.*)$/;
const FIELD = /^:([^:\s][^:]*):(?:[ \t]+(.*))?$/;
const GRID = /^\+(?:[-=]+\+)+[ \t]*$/;
const SIMPLE = /^=+(?: +=+)+[ \t]*$/;
const ADMONITIONS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error', 'admonition']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);

const blank = (l) => l.s.trim() === '';
const indentOf = (s) => s.length - s.trimStart().length;
const idOf = (label) => label.trim().toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
const words = (lines) => lines.map((l) => l.s.trim()).filter(Boolean).join(' ');
const isTitle = (a, b) => !!b && a.s.trim() !== '' && indentOf(a.s) === 0 && !ADORN.test(a.s) && ADORN.test(b.s) && b.s.trimEnd().length >= a.s.trimEnd().length;
const isOver = (lines, i) => ADORN.test(lines[i].s) && !!lines[i + 2] && !blank(lines[i + 1]) && !ADORN.test(lines[i + 1].s) && lines[i + 2].s.trim() === lines[i].s.trim();
const address = (u) => safeUrl(/^[a-z][\w+.-]*:/i.test(u) || /^[/#?.]/.test(u) ? u : `./${u}`);

/** The lines from `i` on that sit deeper than `col`, blank ones among them, as lines cut at the body's own indent. */
function body(lines, i, col) {
  let end = i;
  while (end < lines.length && (blank(lines[end]) || indentOf(lines[end].s) > col)) end++;
  while (end > i && blank(lines[end - 1])) end--;
  const part = lines.slice(i, end);
  const cut = Math.min(...part.filter((l) => !blank(l)).map((l) => indentOf(l.s)));
  return { end, part: part.map((l) => ({ s: l.s.slice(Number.isFinite(cut) ? cut : 0), n: l.n })) };
}

/** A reStructuredText text as { doc, notices }: the doc's title, meta and blocks, and what was kept as words. */
export function fromRst(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '        ').split('\n').map((s, i) => ({ s, n: i + 1 }));
  const st = { lines, levels: [], targets: new Map(), labels: new Map(), told: new Set(), notices: [], at: 0, meta: {}, title: undefined };
  // First pass: each named target's address, and each label's section title (a :ref: says it).
  const styles = new Map();
  for (let i = 0; i < lines.length; i++) {
    const over = isOver(lines, i);
    if (over || (isTitle(lines[i], lines[i + 1]) && !(i > 0 && isOver(lines, i - 1)))) {
      const key = over ? `o${lines[i].s.trim()[0]}` : `u${lines[i + 1].s.trim()[0]}`;
      styles.set(key, (styles.get(key) ?? 0) + 1);
    }
    const m = LABEL.exec(lines[i].s);
    if (!m) continue;
    const name = m[1].replace(/`/g, '').trim().toLowerCase();
    if (m[2]) st.targets.set(name, m[2].trim());
    else {
      let j = i + 1;
      while (j < lines.length && (blank(lines[j]) || (LABEL.test(lines[j].s) && !LABEL.exec(lines[j].s)[2]))) j++;
      const at = lines[j] && isOver(lines, j) ? j + 1 : j;
      if (lines[at] && (at > j || isTitle(lines[at], lines[at + 1]))) st.labels.set(name, { id: idOf(name) || 'section', title: lines[at].s.trim() });
    }
  }
  st.styles = styles;
  let blocks = [];
  try {
    blocks = read(lines, st, 0, true);
  } catch {
    blocks = [{ type: 'paragraph', content: [text(words(lines))] }].filter((b) => b.content[0].value);
  }
  const { title, meta } = st;
  return { doc: { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }, notices: st.notices };
}

function keep(st, kind, n) {
  if (st.told.has(kind)) return;
  st.told.add(kind);
  st.notices.push({ code: RST_KEPT_AS_TEXT, path: `/blocks/${st.at}`, line: n, kind, fix: 'its words are kept; write it as a paragraph, a list or a supported directive' });
}

// Lines read as blocks; `depth` counts bodies, `top` is the page itself (titles, labels and meta live there).
function read(lines, st, depth, top = false) {
  if (depth > DEEPEST) return words(lines) ? [{ type: 'paragraph', content: [text(words(lines))] }] : [];
  const out = [];
  let label = null;
  let i = 0;
  const push = (...bs) => out.push(...bs.filter(Boolean));
  while (i < lines.length) {
    const l = lines[i];
    const s = l.s;
    if (top) st.at = out.length;
    if (blank(l)) {
      i++;
      continue;
    }
    const over = isOver(lines, i);
    if (top && (over || isTitle(l, lines[i + 1]))) {
      const said = (over ? lines[i + 1] : l).s.trim();
      const key = over ? `o${s.trim()[0]}` : `u${lines[i + 1].s.trim()[0]}`;
      i += over ? 3 : 2;
      if (!out.length && st.title === undefined && !st.levels.length && st.styles.get(key) === 1 && !label) {
        st.title = plain(inline(said, st, l.n));
        continue;
      }
      if (!st.levels.includes(key)) st.levels.push(key);
      const content = inline(said, st, l.n);
      push({ type: 'heading', level: Math.min(st.levels.indexOf(key) + 1, 6), ...(label ? { id: label } : {}), content: content.length ? content : [text(said)] });
      label = null;
      continue;
    }
    if (ADORN.test(s) && s.trim().length >= 4 && (!lines[i + 1] || blank(lines[i + 1]))) {
      push({ type: 'divider' });
      i++;
      continue;
    }
    const lab = LABEL.exec(s);
    if (lab) {
      if (!lab[2]) label = st.labels.get(lab[1].replace(/`/g, '').trim().toLowerCase())?.id ?? label;
      i++;
      continue;
    }
    if (top && !out.length && FIELD.test(s)) {
      while (i < lines.length && FIELD.test(lines[i].s)) {
        const [, key, value = ''] = FIELD.exec(lines[i].s);
        const more = body(lines, i + 1, 0);
        st.meta[key.trim().toLowerCase()] = [value, ...more.part.map((x) => x.s)].join(' ').replace(/\s+/g, ' ').trim();
        i = more.end;
      }
      continue;
    }
    const dir = DIRECTIVE.exec(s);
    if (dir) {
      const { end, part } = body(lines, i + 1, 0);
      push(...directive(dir[1].toLowerCase(), (dir[2] ?? '').trim(), part, l.n, st, depth));
      i = end;
      continue;
    }
    if (s.startsWith('..') && /^\.\.(?:[ \t]|$)/.test(s)) {
      if (/^\.\.[ \t]+\|[^|]+\|/.test(s)) keep(st, '|substitution|', l.n);
      i = body(lines, i + 1, 0).end; // a comment, or a substitution's definition
      continue;
    }
    if (GRID.test(s)) {
      let end = i;
      while (end < lines.length && /^[+|]/.test(lines[end].s)) end++;
      push(grid(lines.slice(i, end), st));
      i = end;
      continue;
    }
    if (SIMPLE.test(s)) {
      const r = simple(lines, i, st);
      push(r.block);
      i = r.end;
      continue;
    }
    if (BULLET.test(s) || ENUM.test(s)) {
      const r = list(lines, i, st, depth);
      push(r.block);
      i = r.end;
      continue;
    }
    if (indentOf(s) > 0) {
      const { end, part } = body(lines, i, 0);
      push({ type: 'blockquote', content: inline(words(part), st, l.n) });
      i = end;
      continue;
    }
    let end = i + 1;
    while (end < lines.length && !blank(lines[end]) && indentOf(lines[end].s) === 0 && !isTitle(lines[end], lines[end + 1])) end++;
    let said = words(lines.slice(i, end));
    const literal = said.endsWith('::');
    if (literal) said = said === '::' ? '' : said.replace(/\s*::$/, (m) => (m.trim() === m ? ':' : ''));
    if (said) push({ type: 'paragraph', content: inline(said, st, l.n) });
    i = end;
    if (literal) {
      while (i < lines.length && blank(lines[i])) i++;
      if (i < lines.length && indentOf(lines[i].s) > 0) {
        const code = body(lines, i, 0);
        push({ type: 'code', value: code.part.map((x) => x.s).join('\n') });
        i = code.end;
      }
    }
  }
  return out;
}

function directive(name, arg, part, n, st, depth) {
  const opts = {};
  let k = 0;
  for (; k < part.length && FIELD.test(part[k].s); k++) opts[FIELD.exec(part[k].s)[1].toLowerCase()] = (FIELD.exec(part[k].s)[2] ?? '').trim();
  const rest = part.slice(k);
  if (CODE.has(name)) {
    const value = rest.map((x) => x.s).join('\n').replace(/^\n+|\n+$/g, '');
    return [arg ? { type: 'code', value, lang: arg.toLowerCase() } : { type: 'code', value }];
  }
  if (ADMONITIONS.has(name)) {
    const titled = name === 'admonition';
    const inner = read(titled || !arg ? rest : [{ s: arg, n }, ...rest], st, depth + 1);
    const content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    const tone = name === 'attention' ? 'warning' : toneOf(name);
    return [{ type: 'callout', tone, ...(titled && arg ? { title: arg } : {}), content, ...(inner.length ? { slots: { body: inner } } : {}) }];
  }
  if (name === 'image' || name === 'figure') {
    const src = address(arg);
    const alt = opts.alt;
    const width = /^\d{1,6}(?:px)?$/.test(opts.width ?? '') ? Number.parseInt(opts.width, 10) : opts.width || undefined;
    if (src === null) return alt ? [{ type: 'paragraph', content: [text(alt)] }] : [];
    const image = { type: 'image', src, ...(alt ? { alt } : {}), ...(width !== undefined ? { width } : {}) };
    const caption = name === 'figure' ? words(rest.slice(0, Math.max(rest.findIndex((x, j) => j > 0 && blank(x)), 0) || rest.length)) : '';
    return [name === 'figure' ? { type: 'figure', child: image, ...(caption ? { caption } : {}) } : image];
  }
  keep(st, `.. ${name}::`, n);
  const kept = read(rest, st, depth + 1);
  return [...(arg ? [{ type: 'paragraph', content: inline(arg, st, n) }] : []), ...kept];
}

function list(lines, i, st, depth) {
  const first = lines[i].s;
  const ordered = !BULLET.test(first);
  const mark = ordered ? null : first[0];
  const items = [];
  let start;
  while (i < lines.length) {
    const s = lines[i].s;
    const m = ordered ? ENUM.exec(s) : BULLET.test(s) && s[0] === mark ? BULLET.exec(s) : null;
    if (!m) break;
    const num = ordered ? (m[1] ?? m[2]) : null;
    if (!items.length && num !== '#' && Number(num) !== 1) start = Number(num);
    const width = m[0].length;
    const { end, part } = body(lines, i + 1, width - 1);
    const head = { s: s.slice(width), n: lines[i].n };
    const inner = read([head, ...part], st, depth + 1);
    const content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    items.push(inner.length ? { content, children: inner } : content);
    i = end;
    while (i < lines.length && blank(lines[i])) i++;
  }
  return { end: i, block: { type: 'list', ordered, ...(start !== undefined ? { start } : {}), items } };
}

const cells = (line, cols) => cols.map(([a, b]) => line.slice(a, b).replace(/^\|/, '').trim());
const row = (texts, st, n) => texts.map((t) => inline(t, st, n));

function grid(lines, st) {
  const border = lines[0].s.trimEnd();
  const cols = [];
  for (let a = 0, b = border.indexOf('+', 1); b > 0; a = b, b = border.indexOf('+', b + 1)) cols.push([a, b]);
  const rows = [];
  let cur = null;
  let head = null;
  for (const l of lines.slice(1)) {
    if (GRID.test(l.s)) {
      if (cur) rows.push(cur);
      if (l.s.includes('=')) head = rows.length;
      cur = null;
      continue;
    }
    const got = cells(l.s, cols);
    cur = cur ? cur.map((c, j) => [c, got[j]].filter(Boolean).join(' ')) : got;
  }
  if (cur) rows.push(cur);
  const n = lines[0].n;
  return head ? { type: 'table', head: row(rows[0], st, n), rows: rows.slice(1).map((r) => row(r, st, n)) } : { type: 'table', rows: rows.map((r) => row(r, st, n)) };
}

function simple(lines, i, st) {
  const border = lines[i].s;
  const cols = [];
  for (const m of border.matchAll(/=+/g)) cols.push([m.index, m.index + m[0].length]);
  const spans = cols.map(([a], j) => [a, cols[j + 1]?.[0] ?? Infinity]);
  const rowsOf = (from, to) => {
    const out = [];
    for (const l of lines.slice(from, to)) {
      if (blank(l)) continue;
      const got = spans.map(([a, b]) => l.s.slice(a, b).trim());
      if (out.length && got[0] === '') out[out.length - 1] = out.at(-1).map((c, j) => [c, got[j]].filter(Boolean).join(' '));
      else out.push(got);
    }
    return out;
  };
  const next = (from) => {
    for (let j = from; j < lines.length; j++) if (SIMPLE.test(lines[j].s)) return j;
    return lines.length;
  };
  const b1 = next(i + 1);
  const n = lines[i].n;
  const after = lines[b1 + 1];
  if (after && !blank(after)) {
    const b2 = next(b1 + 1);
    const [head = []] = rowsOf(i + 1, b1);
    return { end: b2 + 1, block: { type: 'table', head: row(head, st, n), rows: rowsOf(b1 + 1, b2).map((r) => row(r, st, n)) } };
  }
  return { end: b1 + 1, block: { type: 'table', rows: rowsOf(i + 1, b1).map((r) => row(r, st, n)) } };
}

// ── inline ──────────────────────────────────────────────────────────────

const INLINE = /``(.+?)``|(?<![\w*])\*\*(?!\s)(.+?)(?<!\s)\*\*|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\*)|:([\w:+.-]+):`([^`]+)`|`([^`<]*?)\s*<([^<>`]+)>`__?|`([^`]+)`__?|`([^`]+)`/g;

function inline(said, st, n) {
  const out = [];
  let last = 0;
  for (const m of said.matchAll(INLINE)) {
    out.push(text(said.slice(last, m.index)));
    last = m.index + m[0].length;
    const [, lit, strong, em, role, roleText, label, url, named, plainWords] = m;
    if (lit !== undefined) out.push({ type: 'code', value: lit });
    else if (strong !== undefined) out.push({ type: 'strong', children: [text(strong)] });
    else if (em !== undefined) out.push({ type: 'em', children: [text(em)] });
    else if (role !== undefined) out.push(roleNode(role, roleText, st, n));
    else if (url !== undefined) {
      const href = address(url.trim());
      const words = label.trim() || url.trim();
      out.push(href === null ? text(words) : { type: 'link', href, children: [text(words)] });
      if (label.trim()) st.targets.set(label.trim().toLowerCase(), url.trim());
    } else if (named !== undefined) {
      const to = st.targets.get(named.trim().toLowerCase());
      const href = to === undefined ? null : address(to);
      out.push(href === null ? text(named) : { type: 'link', href, children: [text(named)] });
    } else out.push({ type: 'em', children: [text(plainWords)] });
  }
  out.push(text(said.slice(last)));
  return merge(out);
}

function roleNode(role, said, st, n) {
  const m = /^(.*?)\s*<([^<>]+)>$/.exec(said);
  const words = m ? m[1] : said;
  if (role === 'ref') {
    const label = st.labels.get((m ? m[2] : said).trim().toLowerCase());
    if (label) return { type: 'link', href: `#${label.id}`, children: [text(m ? words : label.title)] };
  } else if (role === 'code' || role === 'literal') return { type: 'code', value: said };
  else if (role === 'strong') return { type: 'strong', children: [text(said)] };
  else if (role === 'emphasis') return { type: 'em', children: [text(said)] };
  keep(st, `:${role}:`, n);
  return text(words);
}

const plain = (nodes) => nodes.map((x) => (x.type === 'text' || x.type === 'code' ? x.value : plain(x.children ?? []))).join('');
