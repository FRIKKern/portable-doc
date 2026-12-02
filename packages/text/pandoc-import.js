// SPDX-License-Identifier: Apache-2.0
// Pandoc and Quarto Markdown's extras, read before the parse as Markdown the import already reads,
// line for line, so every notice keeps its source line. Fenced code is left as it is.
//   ::: {.callout-warning title="x"}   a fenced div of a tone class (note, tip, warning, important,
//   ::: {.note}                         caution, callout-*) is a :::tone[title] admonition, its
//                                       title from title= or the first heading inside; divs pair
//                                       as Pandoc pairs them, the outer given more colons; a div of
//                                       other classes is unwrapped, its content kept, one notice
//   Term / : definition                 a list item: the term in bold, then the definition
//   Head / ---- ----- / rows            a simple table, a GFM table, align from the column edges
//   +----+----+ grid                    a GFM table, a cell's lines joined, padded with blank lines
//   | line / | line                     two or more lines: one paragraph with hard breaks
//   [@key, p. 4] [-@key]                inline code as written, one notice naming the keys

import { codeSpan } from './util.js';

/** The code of the notice that a Pandoc fenced div with no tone class was unwrapped: its content kept, its `classes` named. */
export const PANDOC_DIV_UNWRAPPED = 'pandoc_div_unwrapped';
/** The code of the one notice that Pandoc citations were kept as inline code, naming their `keys`. */
export const PANDOC_CITATIONS_KEPT = 'pandoc_citations_kept_as_code';

const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const BRACE_OPEN = /^:{3,}[ \t]*\{([^{}]*)\}[ \t]*:*[ \t]*$/;
const WORD_OPEN = /^:{3,}[ \t]*([A-Za-z][\w-]*)(.*)$/;
const DIV_CLOSE = /^:{3,}[ \t]*$/;
const ATTR = /([.#])([^\s{}"=.#]+)|([^\s{}"=.#]+)=(?:"([^"]*)"|([^\s"]+))/g;
const TONES = new Set(['note', 'tip', 'warning', 'important', 'caution']);
const HEADING = /^#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const DEF = /^:([ \t]+)(\S.*)$/;
const NOT_TERM = /^(?:[ \t]{4}|[#>:|+<]|[-*+][ \t]|\d+[.)][ \t]|$)/;
const SIMPLE_RULE = /^ *-{2,}(?: +-{2,})+ *$/;
const GRID_TOP = /^\+(?::?-+:?\+)+$/;
const LINE_BLOCK = /^\|(?: (.*))?$/;
const PIPE_DELIM = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const CITE = /(?<![\\!])\[([^[\]\n]{0,300}?(?<![\w.])-?@\w[^[\]\n]{0,300})\](?![([:])/g;
const KEY = /(?<![\w.])-?@(\w(?:[\w:.#$%&+?<>~/-]*\w)?)/g;

const blank = (l) => l.trim() === '';
const row = (cells) => `| ${cells.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`.replace(/ {2,}\|/g, ' |');
const DELIM = { left: ':---', right: '---:', center: ':---:', default: '---' };

/** Which lines are fenced code, the fence lines too. */
function fencedLines(lines) {
  let open = null;
  return lines.map((l) => {
    const m = FENCE.exec(l);
    if (open) {
      if (m && m[1][0] === open[0] && m[1].length >= open.length && blank(l.slice(m[0].length))) open = null;
      return true;
    }
    if (!m || (m[1][0] === '`' && l.slice(m[0].length).includes('`'))) return false;
    open = m[1];
    return true;
  });
}

// An opener's { classes, title }: a brace block's, or a bare word's (Pandoc's `::: warning`).
function attrsOf(line) {
  const brace = BRACE_OPEN.exec(line);
  if (!brace) {
    const m = WORD_OPEN.exec(line);
    // `:::tip`, `:::tip[Title]`, `:::tip Title`, `::: warning :::`; not `:::tipx!`.
    return m && /^(?:$|[ \t[{])/.test(m[2]) ? { classes: [m[1]], rest: m[2], word: true } : null;
  }
  const classes = [];
  let title = null;
  for (const m of brace[1].matchAll(ATTR)) {
    if (m[1] === '.') classes.push(m[2]);
    else if (m[3] === 'title') title = m[4] ?? m[5];
  }
  return { classes, title };
}

const toneClass = (c) => (TONES.has(c) ? c : c.startsWith('callout-') && c.length > 8 ? c.slice(8) : null);

/**
 * Fenced divs, paired as Pandoc pairs them: any line of three colons or more closes the innermost.
 * Only a text with a Pandoc opener ({…}, `callout-`, trailing colons) is rewritten, so Docusaurus
 * admonitions read as before. Each kept div gets 2 + its height in colons, so the admonition rule's
 * "an outer one has more colons" nests them as Pandoc does.
 */
function divs(out, skip, notices) {
  const pandoc = out.some((l, i) => !skip[i] && (BRACE_OPEN.test(l) || /^:{3,}[ \t]*callout-/.test(l) || /^:{3,}[ \t]*[A-Za-z][\w-]*[ \t]+:{3,}[ \t]*$/.test(l)));
  if (!pandoc) return;
  const stack = [];
  const pairs = [];
  out.forEach((l, i) => {
    if (skip[i]) return;
    const attrs = DIV_CLOSE.test(l) ? null : attrsOf(l);
    if (attrs) stack.push({ open: i, attrs, height: 1 });
    else if (DIV_CLOSE.test(l) && stack.length) {
      const div = stack.pop();
      if (stack.length) stack.at(-1).height = Math.max(stack.at(-1).height, div.height + 1);
      pairs.push({ ...div, close: i });
    }
  });
  for (const { open, close, attrs, height } of pairs.sort((a, b) => a.open - b.open)) {
    const colons = ':'.repeat(2 + height);
    const tone = attrs.classes.map(toneClass).find(Boolean);
    skip[open] = skip[close] = true;
    if (attrs.word) {
      // A bare word keeps what follows it (a Docusaurus title), less Pandoc's trailing colons.
      const word = attrs.classes[0];
      out[open] = colons + (word.startsWith('callout-') && tone ? tone : word) + attrs.rest.replace(/[ \t]*:{3,}[ \t]*$/, '');
      out[close] = colons;
    } else if (tone) {
      let title = attrs.title ?? null;
      let first = open + 1;
      while (first < close && blank(out[first])) first++;
      const heading = title === null && first < close && !skip[first] ? HEADING.exec(out[first]) : null;
      if (heading) {
        title = heading[1];
        out[first] = '';
      }
      out[open] = `${colons}${tone}${title ? `[${title}]` : ''}`;
      out[close] = colons;
    } else {
      out[open] = out[close] = '';
      notices.push({ code: PANDOC_DIV_UNWRAPPED, path: '/blocks', line: open + 1, lines: close - open + 1, classes: attrs.classes });
    }
  }
}

// Each column's align from its rule's colons (`:--`, `--:`, `:-:`), for a grid table.
const gridAlign = (seg) => (seg.startsWith(':') ? (seg.endsWith(':') ? 'center' : 'left') : seg.endsWith(':') ? 'right' : 'default');

/** Grid tables: a +---+ border, rows of | lines up to each border, a +===+ under the head row. */
function gridTables(out, skip) {
  for (let i = 0; i < out.length; i++) {
    if (skip[i] || !GRID_TOP.test(out[i].trimEnd()) || (i > 0 && !blank(out[i - 1]))) continue;
    const top = out[i].trimEnd();
    const plus = [...top].flatMap((c, k) => (c === '+' ? [k] : []));
    const border = (l) => l.length === top.length && plus.every((k) => l[k] === '+') && /^[+:=-]+$/.test(l) && /^\+[^+]*[-=]/.test(l);
    const rows = [];
    let cur = [];
    let head = 0;
    let align = top;
    let end = i;
    let bad = false;
    for (let j = i + 1; j < out.length && !skip[j] && !bad; j++) {
      const l = out[j].trimEnd();
      if (border(l)) {
        bad = !cur.length || (l.includes('=') && (rows.length > 0 || head > 0));
        rows.push(cur);
        cur = [];
        end = j;
        if (l.includes('=')) {
          head = 1;
          align = l;
        }
      } else if (l.length === top.length && plus.every((k) => l[k] === '|')) cur.push(l);
      else break;
    }
    // A row with no border under it, a span (no | where a column edge is) or a second head: no grid table.
    if (bad || cur.length || !rows.length || rows.length === head) continue;
    const cols = plus.slice(1).map((k, c) => [plus[c] + 1, k]);
    // A cell's lines as one run: lines of a paragraph joined by a space, paragraphs and list items by a <br>.
    const cell = (lines, [a, b]) => lines.map((l) => l.slice(a, b).trim()).join('\n').split(/\n{2,}|\n(?=[-*+] |\d+[.)] )/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('<br>');
    const cells = (lines) => cols.map((c) => cell(lines, c));
    const lines = [row(head ? cells(rows[0]) : cols.map(() => '')), `| ${cols.map(([a, b]) => DELIM[gridAlign(align.slice(a, b))]).join(' | ')} |`, ...rows.slice(head).map((r) => row(cells(r)))];
    for (let k = i; k <= end; k++) {
      out[k] = lines[k - i] ?? '';
      skip[k] = true;
    }
    i = end;
  }
}

/** Simple tables: a head line, a rule of dash runs (one per column) under it, rows up to a blank line. */
function simpleTables(out, skip) {
  for (let i = 1; i < out.length; i++) {
    if (skip[i] || skip[i - 1] || !SIMPLE_RULE.test(out[i]) || blank(out[i - 1]) || (i > 1 && !blank(out[i - 2]))) continue;
    const runs = [...out[i].matchAll(/-+/g)].map((m) => [m.index, m.index + m[0].length]);
    let end = i;
    while (end + 1 < out.length && !skip[end + 1] && !blank(out[end + 1])) end++;
    if (end === i) continue;
    // Each column's start in a line: its run's start, or where text spilling into the gap before it ends.
    const cuts = (l) => runs.map(([s], c) => {
      if (!c) return 0;
      for (let p = runs[c - 1][1]; p < s; p++) if (l[p] === undefined || l[p] === ' ') return p;
      return s;
    });
    const split = (l) => cuts(l).map((a, c, all) => l.slice(a, all[c + 1] ?? l.length).trim());
    const headCuts = cuts(out[i - 1]);
    const align = runs.map(([s, e], c) => {
      const part = out[i - 1].slice(headCuts[c], headCuts[c + 1] ?? out[i - 1].length);
      if (blank(part)) return 'default';
      const from = headCuts[c] + part.search(/\S/);
      const to = headCuts[c] + part.trimEnd().length;
      const left = from === s;
      const right = to === e;
      return left === right ? (left ? 'default' : 'center') : left ? 'left' : 'right';
    });
    out[i - 1] = row(split(out[i - 1]));
    out[i] = `| ${align.map((a) => DELIM[a]).join(' | ')} |`;
    for (let k = i + 1; k <= end; k++) out[k] = row(split(out[k]));
    for (let k = i - 1; k <= end; k++) skip[k] = true;
    i = end;
  }
}

// A line block's line, as a paragraph line: leading spaces kept as no-break spaces, nothing it starts with opening a block.
function lineOf(s) {
  const lead = /^ */.exec(s)[0].length;
  const l = ' '.repeat(lead) + s.slice(lead);
  if (l === '') return ' ';
  if (/^(?:[-+*=](?:[ \t]|$)|#{1,6}(?:[ \t]|$)|>|`{3,}|~{3,}|[=-]+[ \t]*$)/.test(l)) return `\\${l}`;
  return l.replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2');
}

/** Line blocks: a run of two or more `| ` lines after a blank line, no GFM table. */
function lineBlocks(out, skip) {
  for (let i = 0; i < out.length; i++) {
    if (skip[i] || !LINE_BLOCK.test(out[i]) || (i > 0 && !blank(out[i - 1]))) continue;
    let end = i;
    while (end + 1 < out.length && !skip[end + 1] && LINE_BLOCK.test(out[end + 1])) end++;
    const run = out.slice(i, end + 1);
    if (run.length < 2 || run.some((l) => l.includes('-') && PIPE_DELIM.test(l))) {
      i = end;
      continue;
    }
    run.forEach((l, k) => {
      out[i + k] = lineOf(LINE_BLOCK.exec(l)[1] ?? '') + (k < run.length - 1 ? '\\' : '');
      skip[i + k] = true;
    });
    i = end;
  }
}

/** Definition lists: a term line, then `: definition` lines (a blank line between allowed), as list items. */
function definitionLists(out, skip) {
  const inList = [];
  for (let i = 1; i < out.length; i++) {
    const m = skip[i] ? null : DEF.exec(out[i]);
    if (!m) continue;
    const t = blank(out[i - 1]) ? i - 2 : i - 1;
    if (t < 0) continue;
    if (!inList[t]) {
      if (skip[t] || NOT_TERM.test(out[t]) || (t > 0 && !blank(out[t - 1]) && !inList[t - 1])) continue;
      out[t] = `- **${out[t].trim()}**`;
      skip[t] = inList[t] = true;
    }
    out[i] = ' ' + m[1] + m[2];
    skip[i] = inList[i] = true;
    // The definition's indented lines, blank ones between them too, are in it.
    for (let j = i + 1; j < out.length && !skip[j];) {
      let k = j;
      while (k < out.length && blank(out[k])) k++;
      if (k >= out.length || skip[k] || !/^[ \t]{2}/.test(out[k])) break;
      for (; j <= k; j++) inList[j] = true;
    }
  }
}

// Each code span's [start, end) in a line: a backtick run up to the next run as long. Linear.
function codeSpans(l) {
  const runs = [...l.matchAll(/`+/g)];
  const next = [];
  const seen = new Map();
  for (let k = runs.length - 1; k >= 0; k--) {
    next[k] = seen.get(runs[k][0].length) ?? -1;
    seen.set(runs[k][0].length, k);
  }
  const spans = [];
  for (let k = 0; k < runs.length; k++) {
    if (next[k] < 0) continue;
    const end = runs[next[k]];
    spans.push([runs[k].index, end.index + end[0].length]);
    k = next[k];
  }
  return spans;
}

/** Bracketed citations outside code spans as inline code: the keys, in order, once each. */
function citations(out, fenced) {
  const keys = [];
  let first = -1;
  let last = -1;
  out.forEach((l, i) => {
    if (fenced[i] || !l.includes('@') || !l.includes('[')) return;
    let at = 0;
    let next = '';
    for (const [a, b] of [...codeSpans(l), [l.length, l.length]]) {
      next += l.slice(at, a).replace(CITE, (whole) => {
        for (const k of whole.matchAll(KEY)) if (!keys.includes(k[1])) keys.push(k[1]);
        return codeSpan(whole);
      });
      next += l.slice(a, b);
      at = b;
    }
    if (next === l) return;
    out[i] = next;
    if (first < 0) first = i;
    last = i;
  });
  return keys.length ? { code: PANDOC_CITATIONS_KEPT, path: '/blocks', line: first + 1, lines: last - first + 1, keys } : null;
}

/**
 * Pandoc Markdown as Markdown the import reads, with the same lines: { markdown, notices }, or null
 * when nothing in it is Pandoc's. Notices: one PANDOC_DIV_UNWRAPPED per div kept as its content,
 * then one PANDOC_CITATIONS_KEPT naming every citation key.
 */
export function pandocToMarkdown(md) {
  if (!/:::|^:[ \t]|^ *--|^\+-|^\||@/m.test(md)) return null;
  const out = md.split(/\r\n?|\n/);
  const before = out.join('\n');
  const fenced = fencedLines(out);
  const skip = fenced.slice();
  const notices = [];
  divs(out, skip, notices);
  gridTables(out, skip);
  simpleTables(out, skip);
  lineBlocks(out, skip);
  definitionLists(out, skip);
  const cites = citations(out, fenced);
  if (cites) notices.push(cites);
  const markdown = out.join('\n');
  return markdown === before && !notices.length ? null : { markdown, notices };
}
