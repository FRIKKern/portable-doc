// SPDX-License-Identifier: Apache-2.0
// `portable-doc import --report`: what a Markdown note would not survive. Its doc is written back as
// readable Markdown and compared with the note by lines, once the spellings Markdown reads as the same
// are made one; each change left is a hunk at its source line, under the notice that explains it.

import { toMarkdown } from '@portable-doc/text';
import { lineDiff, MAX_LINES } from './diff-text.js';
import { jsonText } from './shared.js';

const FENCE = /^(`{3,}|~{3,})\s*(.*)$/;
const DELIMITER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
const HTML = /^<(?:[A-Za-z][\w-]*(?:[\s/>]|$)|\/|!|\?)/;
const MARKER = /^([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/;

/** Inline text as compared: escapes, `_` emphasis (as `*`), links whose text is their address, and spaces made one. */
export function inline(s) {
  return s
    .replace(/\\\n/g, ' ')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/<((?:https?|mailto):[^<>\s]+)>/g, '$1')
    .replace(/\[([^\]]*)\]\(\s*<?([^()\s<>]*)>?\s*\)/g, (m, text, url) => (text === url ? url : m))
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, (m) => '*'.repeat(m.length))
    .replace(/\s+/g, ' ')
    .trim();
}

// A table row as compared: its cells trimmed between single pipes, a delimiter cell as its alignment.
function row(s) {
  const cells = s.replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
  const cell = (c) => (/^:?-+:?$/.test(c) ? `${c.startsWith(':') ? ':' : ''}-${c.length > 1 && c.endsWith(':') ? ':' : ''}` : inline(c));
  return `| ${cells.map(cell).join(' | ')} |`;
}

/**
 * A Markdown text as units, one per line or per paragraph across its wraps: { line, end, raw, key }, the
 * first and last source line (from 1), the lines as written, and the key compared: * + or - bullets
 * as -, list numbers as 1., setext headings as #, closing #s, quote and list indents, trailing spaces,
 * and table cell padding left out. Code in fences is compared as written, less the fence's indent.
 */
export function unitsOf(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const units = [];
  let open = null; // the paragraph or list item a next line of text joins
  let fence = null; // { char, len, indent, depth, q } inside a fenced block
  let html = false; // inside an HTML block: each line its own unit, up to a blank line
  let table = false;
  const add = (no, raw, fields) => {
    const u = { line: no, end: no, raw, ...fields };
    units.push(u);
    open = null;
    return u;
  };
  let i = 0;
  // Front matter: each line as written, a value's quotes aside.
  if (lines[0]?.trimEnd() === '---') {
    const close = lines.findIndex((l, k) => k > 0 && /^(---|\.\.\.)\s*$/.test(l));
    for (; close > 0 && i <= close; i++) add(i + 1, lines[i], { key: lines[i].trimEnd().replace(/^([\w-]+:\s*)(['"])(.*)\2$/, '$1$3') });
  }
  for (; i < lines.length; i++) {
    const no = i + 1;
    const raw = lines[i];
    let rest = raw.trimEnd();
    if (fence) {
      for (let d = 0; d < fence.depth; d++) rest = rest.replace(/^ {0,3}> ?/, '');
      const t = rest.trim();
      if (t[0] === fence.char && t.length >= fence.len && /^(`+|~+)$/.test(t)) (add(no, raw, { key: `${fence.q}\`\`\`` }), (fence = null));
      else add(no, raw, { key: fence.q + rest.replace(new RegExp(`^ {0,${fence.indent}}`), '') });
      continue;
    }
    let depth = 0;
    while (/^ {0,3}>/.test(rest)) (rest = rest.replace(/^ {0,3}> ?/, '')), depth++;
    const q = '> '.repeat(depth);
    const indent = rest.length - rest.trimStart().length;
    rest = rest.trim();
    if (!rest) {
      open = null;
      html = table = false;
      continue;
    }
    const f = FENCE.exec(rest);
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { char: f[1][0], len: f[1].length, indent, depth, q };
      add(no, raw, { key: `${q}\`\`\`${f[2].trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '').toLowerCase()}` });
      html = table = false;
      continue;
    }
    if (html) {
      add(no, raw, { key: q + rest });
      continue;
    }
    // A setext underline makes the paragraph above it a heading.
    if (open && open.head === q && /^(=+|-+)$/.test(rest)) {
      Object.assign(open, { head: `${q}${rest[0] === '=' ? '#' : '##'} `, end: no, raw: `${open.raw}\n${raw}` });
      open = null;
      continue;
    }
    if (rest.includes('|') && DELIMITER.test(rest)) {
      const last = units.at(-1);
      if (open === last && last.head === q && !last.raw.includes('\n')) last.key = q + row(last.body);
      add(no, raw, { key: q + row(rest) });
      table = true;
      continue;
    }
    if (table && rest.includes('|')) {
      add(no, raw, { key: q + row(rest) });
      continue;
    }
    table = false;
    if (/^([-*_])( *\1){2,}$/.test(rest)) {
      add(no, raw, { key: `${q}---` });
      continue;
    }
    if (!open && HTML.test(rest)) {
      html = true;
      add(no, raw, { key: q + rest });
      continue;
    }
    const h = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/.exec(rest);
    if (h) {
      add(no, raw, { head: `${q}${h[1]} `, body: h[2] ?? '' });
      continue;
    }
    const m = MARKER.exec(rest);
    // Only a 1. may open a list inside a paragraph; any other number there is its text, wrapped.
    const item = m && !(open && open.head === q && /^\d/.test(m[1]) && !/^1[.)]$/.test(m[1]));
    if (item || /^:\s/.test(rest) || !open || depth > open.depth) {
      const head = item ? `${q}${/^\d/.test(m[1]) ? '1.' : '-'} ` : /^:\s/.test(rest) ? `${q}: ` : q;
      const body = item ? (m[2] ?? '').replace(/^\[([ xX])\](?=\s|$)/, (s, c) => `[${c === ' ' ? ' ' : 'x'}]`) : rest.replace(/^:\s+/, '');
      open = add(no, raw, { head, body: body.replace(/\\$/, ''), depth });
      continue;
    }
    // A wrapped line of the open paragraph or item (a lazy one too).
    Object.assign(open, { body: `${open.body}\n${rest.replace(/\\$/, '')}`, end: no, raw: `${open.raw}\n${raw}` });
  }
  for (const u of units) if (u.key === undefined) u.key = u.head + inline(u.body);
  return units;
}

/**
 * One note's report: { same, hunks: [{ line, before, after, notice }] }. `doc` and `notices` are what
 * import gave for `text`; the doc is written back as readable Markdown, front matter kept, and each
 * change is one hunk: its first source line, the lines as written and as written back, and the code
 * of the first notice whose lines it touches, else null.
 */
export function noteReport(text, doc, notices, options = {}) {
  const before = unitsOf(text);
  const after = unitsOf(toMarkdown(doc, { ...options, frontMatter: true }));
  if (before.length > MAX_LINES || after.length > MAX_LINES) return { same: false, hunks: [{ line: 1, before: `more than ${MAX_LINES} lines to compare`, after: '', notice: null }] };
  const ops = lineDiff(before.map((u) => u.key), after.map((u) => u.key));
  const changes = [];
  let i = 0;
  let j = 0;
  let change = null;
  for (const { op } of ops) {
    if (op === '=') {
      i++, j++, (change = null);
      continue;
    }
    if (!change) changes.push((change = { at: i, gone: [], added: [] }));
    if (op === '-') change.gone.push(before[i++]);
    else change.added.push(after[j++]);
  }
  const hunks = changes.map(({ at, gone, added }) => {
    const line = gone[0]?.line ?? before[at]?.line ?? (before.at(-1)?.end ?? 0) + 1;
    const last = gone.at(-1)?.end ?? line;
    const notice = notices.find((n) => Number.isInteger(n.line) && n.line <= last && line <= n.line + Math.max(1, n.lines ?? 1) - 1);
    return { line, before: gone.map((u) => u.raw).join('\n'), after: added.map((u) => u.raw).join('\n'), notice: notice?.code ?? null };
  });
  return { same: !hunks.length, hunks };
}

const side = (mark, text) => (text === '' ? '' : text.split('\n').map((l) => `      ${mark} ${l}`.trimEnd() + '\n').join(''));

/** A note's hunks as text: grouped under each notice in the order they come, then other; each by its line. */
export function hunkText(hunks) {
  const groups = new Map();
  for (const h of [...hunks.filter((x) => x.notice), ...hunks.filter((x) => !x.notice)]) {
    const name = h.notice ?? 'other';
    groups.set(name, [...(groups.get(name) ?? []), h]);
  }
  return [...groups].map(([name, hs]) => `  ${name}\n${hs.map((h) => `    line ${h.line}\n${side('-', h.before)}${side('+', h.after)}`).join('')}`).join('');
}

/**
 * Print the report rows ({ file, same, hunks }, or { ok: false, file, error } for a note that failed,
 * whose error went to stderr already): one row per note, `file: same` or `file: n changes`, its hunks
 * when `verbose`; with `json` the one row (`one`) or { ok, files }. The exit: 2 when a note failed,
 * 1 with `strict` when one is not the same, else 0.
 */
export function printReport(rows, { json, verbose, strict }, io, one = false) {
  if (json) io.stdout(jsonText(one ? rows[0] : { ok: rows.every((r) => r.ok !== false), files: rows }));
  for (const r of json ? [] : rows.filter((x) => x.ok !== false)) {
    const n = r.hunks.length;
    io.stdout(`${r.file}: ${r.same ? 'same' : `${n} change${n === 1 ? '' : 's'}`}\n${verbose ? hunkText(r.hunks) : ''}`);
  }
  return rows.some((r) => r.ok === false) ? 2 : strict && rows.some((r) => r.same === false) ? 1 : 0;
}
