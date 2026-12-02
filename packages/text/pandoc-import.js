// SPDX-License-Identifier: Apache-2.0
// Pandoc Markdown's extras, read by the Markdown import. One pass over the lines, before the parse,
// writes Markdown the import already reads, each line where its source line was, so every notice
// keeps its line:
//   ::: {.note} … :::                    a ::: callout (admonition-import.js) for the tone classes note,
//   ::: {.callout-tip title="x"} … :::   tip, warning, important, caution and Quarto's callout-*; its title
//                                        from title=, else the first heading inside. Nested by fence, so
//                                        `:::` inside `:::` nests: each callout's colons are re-counted.
//   ::: {.other} … :::                   its lines kept as blocks, its fences gone, one notice
//   Term / : definition                  a list: each item the term in bold, then the definition's blocks
//   simple and grid tables               a pipe table whose header line is in `aligned`, so the import
//                                        keeps each column's align from the column edges or colons
//   | line block                         a paragraph with a hard break after each line
//   [@key, p. 4] and [-@key]             inline code as written, one notice listing every key
// Nothing changes in a fence or in inline code.

import { COLON_CLOSE, COLON_OPEN } from './admonition-import.js';
import { codeSpans } from './liquid-import.js';
import { codeSpan, escLineStart } from './util.js';

/** The code of the notice that a Pandoc fenced div whose classes name no callout tone kept its content as blocks. */
export const PANDOC_DIV_UNWRAPPED = 'pandoc_div_unwrapped';
/** The code of the one notice that Pandoc citations are kept as inline code: `keys` lists them. */
export const PANDOC_CITATIONS_KEPT = 'pandoc_citations_kept';

const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const BRACE_OPEN = /^([ ]{0,3})(:{3,})[ \t]*\{([^{}]*)\}[ \t]*:*[ \t]*$/;
const WORD_OPEN = /^([ ]{0,3})(:{3,})[ \t]*([A-Za-z][\w-]*)[ \t]+:+[ \t]*$/;
const COLON_LINE = /^[ ]{0,3}:{3,}/;
const TONE_CLASS = /^(?:note|tip|warning|important|caution)$/i;
const HEADING = /^[ ]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^[ ]*-{2,}(?:[ ]+-{2,})+[ ]*$/;
const GRID_TOP = /^\+(?::?-+:?\+)+[ \t]*$/;
const GRID_SEP = /^\+(?::?[-=]+:?\+)+[ \t]*$/;
const DEF = /^[ ]{0,2}[:~][ \t]+\S/;
const DEF_MORE = /^(?:[ ]{4}|[ ]{0,3}\t)/;
const DELIM = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const LINE = /^\|(?: |$)/;
const NOT_TERM = /^(?:[ ]{4}|[ ]{0,3}\t|[ ]{0,3}(?:[-+*](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|[>#|:~<+{]|`{3}|={3}|!!!|\?\?\?|\[\^))/;
const NOT_HEAD = /^[ ]{0,3}(?:[#>|]|[-+*](?:[ \t]|$))/;
const LIST_MARK = /^(?:[-+*]|\d{1,9}[.)])[ \t]/;
const CITE = /(?<![!\\\]])\[([^[\]\n]*)\](?![([:])/g;
const KEY = /(?:^|[\s;])-?@([\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_])?)/gu;

const blank = (s) => s.trim() === '';
const pipe = (cells) => `| ${cells.map((c) => c.replace(/(?<!\\)\|/g, '\\|')).join(' | ')} |`;
const delim = (aligns) => `| ${aligns.map((a) => (a === 'right' ? '---:' : a === 'center' ? ':---:' : '---')).join(' | ')} |`;

// Which lines are in a fence, its own lines too.
function fenced(lines) {
  const code = new Array(lines.length).fill(false);
  let open = null;
  lines.forEach((l, i) => {
    const m = FENCE.exec(l);
    if (open) {
      code[i] = true;
      if (m && m[1][0] === open[0] && m[1].length >= open.length && blank(m[2])) open = null;
    } else if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
      code[i] = true;
      open = m[1];
    }
  });
  return code;
}

// A brace div's callout word and title, or null when no class names a tone.
function calloutOf(attrs) {
  const classes = [...attrs.matchAll(/(?:^|\s)\.([\w-]+)/g)].map((m) => m[1]);
  const word = classes.map((c) => /^callout-(.+)$/i.exec(c)?.[1] ?? (TONE_CLASS.test(c) ? c : null)).find((w) => w);
  const t = /(?:^|\s)title=(?:"([^"]*)"|'([^']*)'|([^\s"']+))/.exec(attrs);
  return { classes, word: word && /^[A-Za-z][\w-]*$/.test(word) ? word : word ? 'note' : null, title: t ? (t[1] ?? t[2] ?? t[3]).replace(/\s+/g, ' ').trim() : null };
}

// Fenced divs, innermost closed first. When one is a brace div, every closed div's colons are
// re-counted (one more than any div inside), so the import's ::: rule nests them as Pandoc does.
function divs(out, code, notices, put) {
  const stack = [];
  const closed = [];
  let brace = false;
  for (let i = 0; i < out.length; i++) {
    if (code[i]) continue;
    const b = BRACE_OPEN.exec(out[i]);
    const w = b ? null : WORD_OPEN.exec(out[i]);
    const body = out[i].replace(/^[ ]{0,3}/, '');
    if (b || w || COLON_OPEN.test(body)) {
      if (b) brace = true;
      stack.push({ open: i, attrs: b ? b[3] : null, word: w ? w[3] : null, children: [] });
    } else if (stack.length && COLON_CLOSE.test(body)) {
      const node = stack.pop();
      node.close = i;
      if (stack.length) stack.at(-1).children.push(node);
      closed.push(node);
    }
  }
  for (const node of closed) {
    const prefix = (l) => /^[ ]{0,3}/.exec(out[l])[0];
    if (node.word !== null) put(node.open, `${prefix(node.open)}${/^[ ]{0,3}(:+)/.exec(out[node.open])[1]}${node.word}`);
    if (!brace) continue;
    const callout = node.attrs === null ? null : calloutOf(node.attrs);
    node.kept = node.attrs === null || callout.word !== null;
    node.inner = node.children.reduce((most, c) => Math.max(most, c.kept ? c.colons : c.inner), 2);
    node.colons = Math.max(3, node.inner + 1);
    const colons = ':'.repeat(node.colons);
    if (!node.kept) {
      put(node.open, '');
      put(node.close, '');
      notices.push({ code: PANDOC_DIV_UNWRAPPED, path: '/blocks', line: node.open + 1, lines: node.close - node.open + 1, classes: callout.classes });
      continue;
    }
    if (callout) {
      let { title } = callout;
      if (title === null) {
        let k = node.open + 1;
        while (k < node.close && blank(out[k])) k++;
        const h = k < node.close && !code[k] ? HEADING.exec(out[k]) : null;
        if (h) {
          title = h[1].replace(/[ \t]+\{[^{}]*\}$/, '').trim();
          put(k, '');
        }
      }
      put(node.open, `${prefix(node.open)}${colons}${callout.word}${title ? `[${title}]` : ''}`);
    } else put(node.open, out[node.open].replace(/^([ ]{0,3}):+/, `$1${colons}`));
    put(node.close, `${prefix(node.close)}${colons}`);
  }
}

// A column's align from where its header text sits under its dashes, as Pandoc reads a simple table.
function edgeAlign(line, from, to, g) {
  const seg = line.slice(from, to);
  if (blank(seg)) return null;
  const start = from + seg.search(/\S/);
  const end = from + seg.trimEnd().length;
  const left = start === g.s;
  const right = end === g.e;
  return right && !left ? 'right' : left && !right ? 'left' : !left && !right ? 'center' : null;
}

// A grid cell's lines as one cell: lines of a paragraph one space apart, paragraphs and list items a hard break apart.
function gridCell(lines) {
  const parts = [];
  let cur = [];
  for (const raw of lines) {
    const l = raw.trim();
    if (l === '' || (cur.length && LIST_MARK.test(l))) {
      if (cur.length) parts.push(cur.join(' '));
      cur = [];
    }
    if (l !== '') cur.push(l);
  }
  if (cur.length) parts.push(cur.join(' '));
  return parts.join('<br>');
}

/**
 * Pandoc Markdown as { markdown, aligned, notices }: the Markdown the import reads, line for line,
 * the lines (from 0) that start a table whose column aligns it keeps, and a PANDOC_DIV_UNWRAPPED
 * notice per div unwrapped and one PANDOC_CITATIONS_KEPT for the citations, by line. Null when
 * the text has none of them. `meter` is the import's (import-work.js): each line written is charged
 * its bytes, and from where it runs out the lines are left as they are and `meter.stop` says where.
 */
export function pandocToMarkdown(md, meter = null) {
  const lines = md.split(/\r\n?|\n/);
  const out = [...lines];
  const n = out.length;
  const code = fenced(lines);
  const notices = [];
  const aligned = new Set();
  // Each line written is charged its bytes on the import's meter. From the line where the meter
  // runs out (or where a pass before this one stopped) no line is written: each keeps its source,
  // and the parse keeps them as plain text with its budget notice.
  let stop = meter ? meter.stop : Infinity;
  const put = (k, s) => {
    if (k >= stop) return;
    out[k] = s;
    if (meter && !meter.spend(s.length + 1)) stop = k;
  };
  divs(out, code, notices, put);

  const start = (i) => i === 0 || blank(out[i - 1]) || COLON_LINE.test(out[i - 1]);
  const anyCode = (from, to) => code.slice(from, to).some((c) => c);

  const grid = (i) => {
    if (!GRID_TOP.test(out[i])) return null;
    const top = out[i].trimEnd();
    const bounds = [];
    for (let k = 0; k < top.length; k++) if (top[k] === '+') bounds.push(k);
    const at = (l, ch) => l.trimEnd().length === top.length && bounds.every((b) => l[b] === ch);
    const rows = [];
    let cur = [];
    let head = 0;
    let marks = top;
    let end = -1;
    for (let j = i + 1; j < n && end < 0; j++) {
      const l = out[j];
      if (code[j]) return null;
      if (GRID_SEP.test(l) && at(l, '+')) {
        if (!cur.length) return null;
        rows.push(cur);
        cur = [];
        if (l.includes('=')) {
          if (head) return null;
          head = rows.length;
          marks = l;
        }
        if (j + 1 >= n || !out[j + 1].startsWith('|')) end = j + 1;
      } else if (l.startsWith('|') && at(l, '|')) cur.push(l);
      else return null;
    }
    if (end < 0 || (end < n && !blank(out[end]))) return null;
    const cols = bounds.slice(0, -1).map((b, k) => [b + 1, bounds[k + 1]]);
    const aligns = cols.map(([a, b]) => {
      const seg = marks.slice(a, b);
      return seg.startsWith(':') && seg.endsWith(':') ? 'center' : seg.endsWith(':') ? 'right' : seg.startsWith(':') ? 'left' : null;
    });
    const cells = (rowLines) => cols.map(([a, b]) => gridCell(rowLines.map((l) => l.slice(a, b))));
    const headRow = head ? cells(rows.slice(0, head).flatMap((r, k) => (k ? ['', ...r] : r))) : cols.map(() => '');
    const body = rows.slice(head).map(cells);
    const written = [pipe(headRow), delim(aligns), ...body.map(pipe)];
    for (let k = i; k < end; k++) put(k, written[k - i] ?? '');
    aligned.add(i);
    return end;
  };

  const simple = (i) => {
    const headless = RULE.test(out[i]);
    if (!headless && (i + 1 >= n || !RULE.test(out[i + 1]) || NOT_HEAD.test(out[i]) || code[i + 1])) return null;
    const rule = headless ? i : i + 1;
    let j = rule + 1;
    while (j < n && !blank(out[j]) && !RULE.test(out[j]) && !code[j]) j++;
    const rows = out.slice(rule + 1, j);
    if (!rows.length) return null;
    const closing = j < n && RULE.test(out[j]);
    if (headless && !closing) return null;
    const end = closing ? j + 1 : j;
    if (end < n && !blank(out[end])) return null;
    const groups = [...out[rule].matchAll(/-+/g)].map((m) => ({ s: m.index, e: m.index + m[0].length }));
    const span = (k) => [k ? groups[k].s : 0, k + 1 < groups.length ? groups[k + 1].s : undefined];
    const cells = (l) => groups.map((_, k) => l.slice(span(k)[0], span(k)[1]).trim());
    const edge = headless ? rows[0] : out[i];
    const aligns = groups.map((g, k) => {
      const [from, to] = span(k);
      const a = edgeAlign(edge, from, to ?? edge.length, g);
      return a === 'left' ? null : a;
    });
    const written = [pipe(headless ? groups.map(() => '') : cells(out[i])), delim(aligns), ...rows.map(cells).map(pipe)];
    for (let k = i; k < end; k++) put(k, written[k - i] ?? '');
    aligned.add(i);
    return end;
  };

  const lineBlock = (i) => {
    if (!LINE.test(out[i]) || /\|[ \t]*$/.test(out[i].slice(1))) return null;
    let j = i;
    while (j < n && !code[j] && (LINE.test(out[j]) || (j > i && /^ +\S/.test(out[j])))) {
      if (DELIM.test(out[j])) return null;
      j++;
    }
    if (j < n && !blank(out[j])) return null;
    for (let k = i; k < j; k++) {
      const lead = LINE.test(out[k]);
      const raw = lead ? out[k].slice(2) : out[k].trim();
      const pad = lead ? /^ */.exec(raw)[0].length : 0;
      const rest = raw.slice(pad);
      let s = rest === '' && !pad ? ' ' : pad ? ' '.repeat(pad) + rest : escLineStart(rest);
      if (k + 1 < j && LINE.test(out[k + 1])) s += s.endsWith('\\') ? '  ' : '\\';
      put(k, s);
    }
    return j;
  };

  const isTerm = (k) => k < n && !code[k] && !blank(out[k]) && !NOT_TERM.test(out[k]) && !RULE.test(out[k]) && !/(?:\\| {2})$/.test(out[k]);
  const defAt = (k) => (k < n && !code[k] && DEF.test(out[k]) ? k : k + 1 < n && blank(out[k]) && !code[k + 1] && DEF.test(out[k + 1]) ? k + 1 : -1);
  const mark = (k) => {
    put(k, out[k].replace(/^([ ]{0,2})[:~]/, '$1 '));
  };
  const defList = (i) => {
    if (!isTerm(i) || defAt(i + 1) < 0) return null;
    let k = i;
    while (isTerm(k) && defAt(k + 1) >= 0) {
      put(k, `- **${out[k].trim()}**`);
      let j = defAt(k + 1);
      for (;;) {
        while (j < n && (code[j] || !blank(out[j]))) {
          if (!code[j] && DEF.test(out[j])) mark(j);
          j++;
        }
        let m = j;
        while (m < n && blank(out[m])) m++;
        if (m < n && (code[m] ? DEF_MORE.test(out[m]) : DEF.test(out[m]) || DEF_MORE.test(out[m]))) {
          j = m;
          continue;
        }
        k = m;
        break;
      }
    }
    return k;
  };

  for (let i = 0; i < n && i < stop; ) {
    if (code[i] || blank(out[i]) || !start(i)) {
      i++;
      continue;
    }
    if (anyCode(i, i + 2)) {
      i++;
      continue;
    }
    i = grid(i) ?? simple(i) ?? lineBlock(i) ?? defList(i) ?? i + 1;
  }

  const keys = [];
  let first = -1;
  let last = -1;
  for (let i = 0; i < n && i < stop; i++) {
    if (code[i] || COLON_LINE.test(out[i]) || !out[i].includes('@')) continue;
    const spans = codeSpans(out[i]);
    const line = out[i].replace(CITE, (m, inner, at) => {
      if (spans.some(([a, b]) => at < b && at + m.length > a)) return m;
      const found = [...inner.matchAll(KEY)].map((k) => k[1]);
      if (!found.length) return m;
      for (const k of found) if (!keys.includes(k)) keys.push(k);
      return codeSpan(m);
    });
    if (line !== out[i]) {
      put(i, line);
      if (first < 0) first = i;
      last = i;
    }
  }
  if (keys.length) notices.push({ code: PANDOC_CITATIONS_KEPT, path: '/blocks', line: first + 1, lines: last - first + 1, keys });

  for (let k = stop; k < n; k++) out[k] = lines[k];
  if (meter) meter.stop = stop;
  if (out.every((l, i) => l === lines[i])) return null;
  notices.sort((a, b) => a.line - b.line);
  return { markdown: out.join('\n'), aligned, notices };
}
