// SPDX-License-Identifier: Apache-2.0
// Pandoc's Markdown extras, read by the Markdown import. One pass over the lines, before the parse
// and after liquid-import.js, writes Markdown and HTML the import already reads:
//   ::: {.note} … :::  ::: warning … :::      a :::type admonition (admonition-import.js): a callout of
//   ::: {.callout-tip title="x"} … :::        that tone (note, tip, warning, important, caution, and
//                                             Quarto's callout-*), titled by title= or the heading it
//                                             opens with. Nested by colon count; another class keeps its
//                                             body as blocks, one notice per class name.
//   Term, then `:   definition` (or `~`)      a list item: the term in bold, a hard break, the definition
//   a header over a dashed rule of columns    a simple table, as an HTML <table>: align from the edges
//   +---+ borders, +===+ under the head       a grid table, as an HTML <table>: align from the colons;
//                                             a cell of several lines keeps its line breaks
//   | lines                                   a line block: a paragraph with hard breaks
//   [@key, p. 4]  [-@key]                     inline code, one notice naming every key
// A Docusaurus opener with no space or with a title (`:::tip`, `:::tip[Title]`) is only renumbered.
// Nothing changes in a fence or in inline code. Each written line keeps the source line it came from.

import { parser } from './from-markdown-inline.js';
import { codeSpans } from './liquid-import.js';

/** The code of the notice that a fenced div of a class that names no tone kept its body as blocks, without the div. */
export const FENCED_DIV_UNWRAPPED = 'fenced_div_unwrapped';
/** The code of the notice that Pandoc citations were kept as inline code, `keys` naming them. */
export const CITATIONS_KEPT_AS_CODE = 'citations_kept_as_code';

// Divs open at once; one past it stays as written, so the colons stay few.
const MAX_OPEN = 64;
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const DIV_ATTRS = /^ {0,3}:{3,}[ \t]*\{([^{}]*)\}[ \t]*:*[ \t]*$/;
const DIV_WORD = /^ {0,3}:{3,}([ \t]*)([A-Za-z][\w-]*)(.*)$/;
const DIV_CLOSE = /^ {0,3}:{3,}[ \t]*$/;
const TONE = /^(?:callout-)?(note|tip|warning|important|caution|info|danger|success)$/i;
const HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?(?:[ \t]*\{[^{}]*\})?[ \t]*$/;
const DEF = /^ {0,2}[:~][ \t]+(\S.*)$/;
const INDENTED = /^(?: {4}|\t)/;
const RULE = /^[ \t]*-{2,}(?:[ \t]+-{2,})+[ \t]*$/;
const GRID = /^\+(?:[-=:]+\+)+$/;
const LINE = /^\|(?: |$)/;
const DELIMITER = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const CITE = /\[([^[\]`\n]*)\](?![([:\]])/g;
const KEY = /(?:^|[\s;])-?@(\w(?:[\w:.#$%&+?<>~/-]*\w)?)/g;

const blank = (s) => s.trim() === '';

/** Which lines are in a fence, its opening and closing lines too. */
function fenced(lines) {
  let fence = null;
  return lines.map((line) => {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence.char && m[1].length >= fence.len && blank(m[2])) fence = null;
      return true;
    }
    if (!m || (m[1][0] === '`' && m[2].includes('`'))) return false;
    fence = { char: m[1][0], len: m[1].length };
    return true;
  });
}

// A div opener's kind: { tone, title } a callout, { name } a div to unwrap, { rest } a Docusaurus opener; else null.
function opener(line) {
  const a = DIV_ATTRS.exec(line);
  if (a) {
    const classes = [...a[1].matchAll(/(?:^|\s)\.([\w-]+)/g)].map((m) => m[1]);
    const tone = classes.find((c) => TONE.test(c));
    const t = /(?:^|\s)title=(?:"([^"]*)"|'([^']*)'|([^\s"']+))/.exec(a[1]);
    const title = t ? (t[1] ?? t[2] ?? t[3]).replace(/\s+/g, ' ').trim() : '';
    return tone ? { tone: TONE.exec(tone)[1].toLowerCase(), title } : { name: classes[0] ?? '' };
  }
  const w = DIV_WORD.exec(line);
  if (!w) return null;
  if (!w[1] || !/^[ \t]*:*[ \t]*$/.test(w[3])) return { rest: w[2] + w[3] };
  return TONE.test(w[2]) ? { tone: TONE.exec(w[2])[1].toLowerCase(), title: '' } : { name: w[2] };
}

/** The closed divs by opener line, each { open, close, height, ...kind }: a stack pairs each closer with the last open div. */
function divsOf(lines, inside) {
  const divs = new Map();
  const stack = [];
  let over = 0;
  lines.forEach((line, i) => {
    if (inside[i]) return;
    if (DIV_CLOSE.test(line)) {
      if (over) over--;
      else if (stack.length) {
        const d = stack.pop();
        divs.set(d.open, { ...d, close: i });
        if (stack.length) stack.at(-1).height = Math.max(stack.at(-1).height, d.height + 1);
      }
      return;
    }
    const kind = opener(line);
    if (kind && stack.length >= MAX_OPEN) over++;
    else if (kind) stack.push({ open: i, height: 0, ...kind });
  });
  return divs;
}

/** Text with each [@key] citation as inline code; its keys go to `keys`. */
function cite(s, keys) {
  if (!s.includes('@')) return s;
  const spans = codeSpans(s);
  return s.replace(CITE, (whole, inner, at) => {
    const found = [...inner.matchAll(KEY)].map((m) => m[1]);
    if (!found.length || '\\]!['.includes(s[at - 1] ?? ' ') || spans.some(([a, b]) => at >= a && at < b)) return whole;
    for (const k of found) keys.push(k);
    return `\`${whole}\``;
  });
}

// A line block's line, so that it starts no block: its leading spaces kept, a leading marker escaped.
const literal = (s) => s.replace(/^ +/, (sp) => '&nbsp;'.repeat(sp.length)).replace(/^(\d{1,9})([.)])/, '$1\\$2').replace(/^([#>+*=|:~<-])/, '\\$1');

// A table as HTML lines, each [line, at]: `head` and `rows` hold { cells, at }, each cell its Markdown lines.
function htmlTable(head, rows, aligns, first, last, keys) {
  const cell = (tag, lines, k) => `<${tag}${aligns[k] ? ` align="${aligns[k]}"` : ''}>${lines.map((l) => parser.renderInline(cite(l, keys))).join('<br>')}</${tag}>`;
  const row = (r, tag) => `<tr>${r.cells.map((c, k) => cell(tag, c, k)).join('')}</tr>`;
  const out = [['<table>', first]];
  if (head) out.push([`<thead>${row(head, 'th')}</thead>`, head.at]);
  for (const r of rows) out.push([row(r, 'td'), r.at]);
  return [...out, ['</table>', last], ['', last]];
}

// A column's align from where `line`'s text in [a, b) sits against its dashes [s, e): flush with both
// edges none, with the left only left, with the right only right, with neither center.
function edgeAlign(line, a, b, s, e) {
  const text = line.slice(a, b);
  const from = text.search(/\S/);
  if (from < 0) return null;
  const left = a + from <= s;
  const right = a + text.trimEnd().length >= e;
  return left && right ? null : left ? 'left' : right ? 'right' : 'center';
}

// A simple table at line i: a header over a dashed rule, or a rule over rows and under them (no head).
function simpleTable(lines, i, free, keys) {
  const headed = !RULE.test(lines[i]);
  const rule = headed ? i + 1 : i;
  if (rule >= lines.length || !free(rule) || !RULE.test(lines[rule])) return null;
  let end = rule + 1;
  while (end < lines.length && free(end) && !blank(lines[end]) && !(!headed && RULE.test(lines[end]))) end++;
  if (!headed && !(end < lines.length && RULE.test(lines[end]))) return null;
  const bodyEnd = headed && RULE.test(lines[end - 1]) ? end - 1 : end;
  if (bodyEnd <= rule + 1) return null;
  const groups = [...lines[rule].matchAll(/-+/g)].map((m) => [m.index, m.index + m[0].length]);
  // Column k runs from its dashes (the first from the line's start) to the next column's.
  const at = (k) => (k ? groups[k][0] : 0);
  const to = (k) => (k + 1 < groups.length ? groups[k + 1][0] : Infinity);
  const cut = (line) => groups.map((g, k) => line.slice(at(k), to(k)).trim());
  const model = lines[headed ? i : rule + 1];
  const aligns = groups.map(([s, e], k) => edgeAlign(model, at(k), to(k), s, e));
  const rows = [];
  for (let j = rule + 1; j < bodyEnd; j++) rows.push({ cells: cut(lines[j]).map((c) => (c ? [c] : [])), at: j });
  const head = headed ? { cells: cut(lines[i]).map((c) => (c ? [c] : [])), at: i } : null;
  const last = headed ? end - 1 : end;
  return { out: htmlTable(head, rows, aligns, i, last, keys), end: last + 1 };
}

// A grid table at line i: borders with a + at every column edge, rows of | between, +===+ under the head.
function gridTable(lines, i, free, keys) {
  const top = lines[i].trimEnd();
  if (!GRID.test(top)) return null;
  const cuts = [...top.matchAll(/\+/g)].map((m) => m.index);
  const edges = (l, ch) => l.length === top.length && cuts.every((c) => ch.includes(l[c]));
  const groups = [];
  let rows = [];
  let sep = top;
  let headed = false;
  let j = i + 1;
  for (; j < lines.length && free(j); j++) {
    const l = lines[j].trimEnd();
    if (GRID.test(l)) {
      if (!rows.length || !edges(l, '+') || (l.match(/\+/g) ?? []).length !== cuts.length) return null;
      if (l.includes('=')) {
        if (groups.length) return null;
        headed = true;
        sep = l;
      }
      groups.push(rows);
      rows = [];
    } else if (l.startsWith('|') && edges(l, '|+')) rows.push({ l, at: j });
    else break;
  }
  if (rows.length || !groups.length) return null;
  const aligns = cuts.slice(1).map((c, k) => {
    const seg = sep.slice(cuts[k] + 1, c);
    const left = seg.startsWith(':');
    const right = seg.endsWith(':');
    return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
  });
  const read = (g) => ({ cells: cuts.slice(1).map((c, k) => g.map((r) => r.l.slice(cuts[k] + 1, c).trim()).filter((s) => s !== '')), at: g[0].at });
  const all = groups.map(read);
  return { out: htmlTable(headed ? all[0] : null, headed ? all.slice(1) : all, aligns, i, j - 1, keys), end: j };
}

// A line block at line i: `| ` lines (a line that starts with a space goes on with the one before) as one paragraph.
function lineBlock(lines, i, free, keys) {
  if (!LINE.test(lines[i]) || (i + 1 < lines.length && DELIMITER.test(lines[i + 1]))) return null;
  const parts = [];
  let j = i;
  for (; j < lines.length && free(j); j++) {
    if (LINE.test(lines[j])) parts.push({ s: lines[j].slice(2).trimEnd(), at: j });
    else if (/^[ \t]+\S/.test(lines[j])) parts.at(-1).s += ` ${lines[j].trim()}`;
    else break;
  }
  const out = parts.map((p, k) => [cite(literal(p.s), keys) + (k + 1 < parts.length ? '\\' : ''), p.at]);
  return { out: [...out, ['', j - 1]], end: j };
}

// The first line from k that is not blank.
function afterBlanks(lines, k, free) {
  let n = k;
  while (n < lines.length && free(n) && blank(lines[n])) n++;
  return n;
}

// A definition list at line i: terms, each one line over `:` or `~` definitions, as a bullet list.
function defList(lines, i, free, keys) {
  const out = [];
  let j = i;
  let end = i;
  while (j < lines.length && free(j) && !blank(lines[j]) && !/^[ \t]/.test(lines[j]) && !DEF.test(lines[j])) {
    let k = j + 1 < lines.length && blank(lines[j + 1]) ? j + 2 : j + 1;
    if (!(k < lines.length && free(k) && DEF.test(lines[k]))) break;
    out.push([`- **${cite(lines[j].trim(), keys)}**\\`, j]);
    for (let d = 0; k < lines.length && free(k) && DEF.test(lines[k]); d++) {
      if (d) out.push(['', k]);
      out.push([`  ${cite(DEF.exec(lines[k])[1], keys)}`, k]);
      let text = true; // the last line is text, so an unindented line goes on with it
      for (k++; k < lines.length && free(k); k++) {
        const l = lines[k];
        if (blank(l)) {
          const n = afterBlanks(lines, k, free);
          if (n < lines.length && free(n) && INDENTED.test(lines[n])) {
            for (; k < n; k++) out.push(['', k]);
            k--;
            text = false;
            continue;
          }
          if (n < lines.length && free(n) && DEF.test(lines[n])) k = n;
          break;
        }
        if (DEF.test(l) || (!INDENTED.test(l) && !text)) break;
        out.push([`  ${cite(l.replace(INDENTED, ''), keys)}`, k]);
        text = !blank(l);
      }
    }
    end = k;
    j = afterBlanks(lines, k, free);
  }
  return out.length ? { out: [...out, ['', end - 1]], end } : null;
}

/**
 * Markdown with Pandoc's extras as { markdown, from, notices }: the Markdown the import reads,
 * `from[k]` the source line (1-based) of its line k + 1, one { code: FENCED_DIV_UNWRAPPED, path,
 * line, lines, name } per class name of a div unwrapped, and one { code: CITATIONS_KEPT_AS_CODE,
 * path, line, lines, keys } naming every citation key. Null when nothing changes.
 */
export function pandocToMarkdown(md) {
  const lines = md.split(/\r\n?|\n/);
  const inside = fenced(lines);
  const divs = divsOf(lines, inside);
  const closers = new Map([...divs.values()].map((d) => [d.close, d]));
  const free = (j) => !inside[j] && !divs.has(j) && !closers.has(j);
  const out = [];
  const from = [];
  const notices = [];
  const named = new Set();
  const keys = [];
  const drop = new Set();
  let cited = 0;
  let changed = false;
  const emit = (s, at) => {
    out.push(s);
    from.push(at + 1);
  };
  for (const d of divs.values()) {
    if (d.tone === undefined || d.title) continue;
    let h = d.open + 1;
    while (h < d.close && blank(lines[h])) h++;
    const m = h < d.close && free(h) ? HEADING.exec(lines[h]) : null;
    if (m && !blank(m[1])) {
      d.title = m[1].trim();
      drop.add(h);
    }
  }
  for (let i = 0; i < lines.length; ) {
    const start = i;
    const before = keys.length;
    const d = divs.get(i) ?? closers.get(i);
    if (d) {
      // A div's lines: an unwrapped one's as blank lines, else renumbered, after a blank line (no
      // admonition starts in a paragraph). A Docusaurus doc's colons stay as written, nesting as it should.
      const colons = ':'.repeat(3 + d.height);
      let s = '';
      if (d.name !== undefined && d.open === i && !named.has(d.name)) {
        named.add(d.name);
        notices.push({ code: FENCED_DIV_UNWRAPPED, path: '/blocks', line: i + 1, lines: d.close - i + 1, name: d.name });
      }
      if (d.name === undefined && d.close === i) s = colons;
      else if (d.name === undefined) {
        if (i && !blank(lines[i - 1]) && !divs.has(i - 1) && !closers.has(i - 1)) emit('', i);
        s = d.rest !== undefined ? colons + d.rest : `${colons}${d.tone}${d.title ? `[${d.title}]` : ''}`;
      }
      if (s !== lines[i]) changed = true;
      emit(s, i);
      i++;
      continue;
    }
    if (drop.has(i)) {
      i++;
      continue;
    }
    const block = !inside[i] && !blank(lines[i]) && !INDENTED.test(lines[i]) && (i === 0 || blank(lines[i - 1]) || closers.has(i - 1) || divs.has(i - 1))
      ? simpleTable(lines, i, free, keys) ?? gridTable(lines, i, free, keys) ?? lineBlock(lines, i, free, keys) ?? defList(lines, i, free, keys)
      : null;
    if (block) {
      changed = true;
      for (const [s, at] of block.out) emit(s, at);
      i = block.end;
    } else {
      emit(inside[i] ? lines[i] : cite(lines[i], keys), i);
      i++;
    }
    if (keys.length > before) {
      changed = true;
      cited ||= start + 1;
    }
  }
  if (keys.length) notices.push({ code: CITATIONS_KEPT_AS_CODE, path: '/blocks', line: cited, lines: 1, keys: [...new Set(keys)] });
  return changed ? { markdown: out.join('\n'), from, notices } : null;
}
