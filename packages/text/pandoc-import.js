// SPDX-License-Identifier: Apache-2.0
// Pandoc Markdown's extras, as markdown-it rules, so a fence or indented code keeps them as code.
// The import reads them (from-markdown.js):
//   ::: {.note} … :::          a fenced div: a class naming a tone (note, tip, warning, important,
//   ::: {.callout-tip title=x}   caution, danger, or Quarto's callout-<tone>) is a callout, titled by
//   ::: callout-tip              title= or else its first heading; any other is its blocks, unwrapped
//                                (pandoc_div tokens). A closer closes the innermost div open with as
//                                many colons or fewer; one never closed is no div.
//   Term                        a definition list: a list whose items are the term in bold, then
//   :   definition                each definition's blocks (`~` marks one too)
//   Head   Head                 a simple table: column edges from the dashed rule, alignment from
//   -----  ------                 where the head's words sit on it; a table with no head opens and
//                                closes with the rule
//   +-----+-----+               a grid table: `+===+` under the head, colons in a rule align a
//   | a   | b   |                 column; a cell's lines are one run, its blank lines hard breaks
//   | one                       a line block: one paragraph, each line after a hard break
//   [@key, p. 4]                a citation: inline code of it as written, its keys counted on
//                                env.citations for one notice

/** The code of the notice that a fenced div of no callout's class kept its blocks, unwrapped: its `attributes`. */
export const FENCED_DIV_UNWRAPPED = 'fenced_div_unwrapped';
/** The code of the one notice that Pandoc citations stay inline code as written: their `keys`. */
export const CITATIONS_KEPT_AS_CODE = 'citations_kept_as_code';

const lineText = (state, l) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l]);
const rawText = (state, l) => state.src.slice(state.bMarks[l], state.eMarks[l]);
const inLine = (state, l) => l < state.lineMax && !state.isEmpty(l) && state.sCount[l] >= state.blkIndent && state.sCount[l] - state.blkIndent < 4;

/** A fenced div's opener with attributes or a Quarto callout word: [colons, attributes, word]. */
export const DIV_OPEN = /^(:{3,})[ \t]*(?:\{([^{}\n]*)\}|(callout-[A-Za-z]+))[ \t]*:*[ \t]*$/;
const ANY_OPEN = /^:{3,}[ \t]*[^\s:]/;
const DIV_CLOSE = /^(:{3,})[ \t]*$/;
const FENCE = /^(`{3,}|~{3,})/;
const TONES = { note: 'info', important: 'info', tip: 'success', warning: 'warning', caution: 'danger', danger: 'danger' };

// A div's attributes: its classes, title= and Quarto's collapse=.
function attrsOf(raw) {
  const classes = [...raw.matchAll(/(?:^|\s)\.([\w-]+)/g)].map((m) => m[1]);
  const value = (key) => {
    const m = new RegExp(String.raw`(?:^|\s)${key}=(?:"([^"]*)"|'([^']*)'|([^\s"']+))`).exec(raw);
    return m ? (m[1] ?? m[2] ?? m[3]) : null;
  };
  return { classes, title: value('title'), collapse: value('collapse') };
}

// The tone a class names, else null: note, …, or callout-note, ….
function toneOfClass(cls) {
  const word = cls.toLowerCase().replace(/^callout-/, '');
  return Object.hasOwn(TONES, word) ? TONES[word] : null;
}

// Each div opener's line to its closer's, among the lines from `start` to `end` of this container: one
// pass, innermost first. A closer of fewer colons than the innermost open div is text; lines in a
// code fence are neither. Kept per parse, container and end, so each opener costs no scan of its own;
// a line that scan did not see as an opener (a quote's, read with its marks off) is scanned afresh.
const pairs = new WeakMap();
function closerOf(state, start, end) {
  const key = `${state.blkIndent}:${end}`;
  if (!pairs.has(state)) pairs.set(state, new Map());
  const memo = pairs.get(state);
  let found = memo.get(key);
  if (!found || start < found.from || start >= found.stop || !found.openers.has(start)) {
    found = { from: start, stop: end, map: new Map(), openers: new Set() };
    const stack = [];
    let fence = null;
    for (let l = start; l < end; l++) {
      if (state.isEmpty(l)) continue;
      if (state.sCount[l] < state.blkIndent) {
        found.stop = l;
        break;
      }
      const t = lineText(state, l);
      const f = FENCE.exec(t);
      if (fence) {
        if (f && f[1][0] === fence[0] && f[1].length >= fence.length && t.slice(f[1].length).trim() === '') fence = null;
        continue;
      }
      if (f) fence = f[1];
      else if (DIV_CLOSE.test(t)) {
        const k = DIV_CLOSE.exec(t)[1].length;
        if (stack.length && stack.at(-1).k <= k) found.map.set(stack.pop().line, l);
      } else if (ANY_OPEN.test(t)) {
        found.openers.add(l);
        stack.push({ line: l, k: /^:+/.exec(t)[0].length });
      }
    }
    memo.set(key, found);
  }
  return found.map.get(start) ?? -1;
}

// Lines [from, to) as blocks at `indent`, by markdown-it's own tokenize (the import's wrapper).
function body(state, from, to, indent) {
  const { blkIndent, lineMax, parentType } = state;
  state.blkIndent = indent;
  state.lineMax = to;
  state.parentType = 'pandoc';
  state.md.block.tokenize(state, from, to);
  state.blkIndent = blkIndent;
  state.lineMax = lineMax;
  state.parentType = parentType;
}

function fencedDiv(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const m = DIV_OPEN.exec(lineText(state, startLine));
  if (!m) return false;
  const close = closerOf(state, startLine, endLine);
  if (close < 0) return false;
  if (silent) return true;
  const attrs = m[3] ? { classes: [m[3]], title: null, collapse: null } : attrsOf(m[2]);
  const tone = attrs.classes.map(toneOfClass).find((t) => t) ?? null;
  const map = [startLine, close + 1];
  if (tone) {
    const fold = attrs.collapse === 'true' ? { collapsible: true, collapsed: true } : attrs.collapse === 'false' ? { collapsible: true } : {};
    const open = state.push('admonition_open', 'div', 1);
    open.map = map;
    let title = attrs.title?.trim() ?? '';
    if (title) state.push('admonition_title', '', 0).content = title;
    const first = state.tokens.length;
    body(state, startLine + 1, close, state.blkIndent);
    // No title=: a heading that opens the body is the title (Quarto's form).
    const [h, words] = state.tokens.slice(first, first + 2);
    if (!title && h?.type === 'heading_open' && words?.type === 'inline' && words.content.trim()) {
      title = words.content.trim();
      const tok = new state.Token('admonition_title', '', 0);
      tok.content = title;
      state.tokens.splice(first, 3, tok);
    }
    open.meta = { tone, fold, title: title === '' ? null : title };
    state.push('admonition_close', 'div', -1);
  } else {
    const open = state.push('pandoc_div_open', 'div', 1);
    open.map = map;
    open.meta = { attributes: (m[2] ?? m[3]).trim() };
    body(state, startLine + 1, close, state.blkIndent);
    state.push('pandoc_div_close', 'div', -1);
  }
  state.line = close + 1;
  return true;
}

// ── definition lists ───────────────────────────────────────────────────

const DEF = /^[:~]([ \t]+)\S/;
const isDef = (state, l) => inLine(state, l) && DEF.test(lineText(state, l));

// A definition at `l`: its content column, and its end: its lines indented to that column, lazy
// lines right after a non-blank one, and blank lines between them.
function definition(state, l, endLine) {
  const pos = state.bMarks[l] + state.tShift[l];
  let col = state.sCount[l] + 1;
  let at = pos + 1;
  for (; at < state.eMarks[l] && (state.src[at] === ' ' || state.src[at] === '\t'); at++) col = state.src[at] === '\t' ? col + 4 - (col % 4) : col + 1;
  let end = l + 1;
  for (let k = l + 1; k < endLine; k++) {
    if (state.isEmpty(k)) continue;
    // A lazy line goes on the line before it, unless a definition follows it: then it is the next term.
    const lazy = k === end && !isDef(state, k) && !isDef(state, k + 1) && state.sCount[k] >= state.blkIndent;
    if (state.sCount[k] < col && !lazy) break;
    end = k + 1;
  }
  return { line: l, end, col, at };
}

function definitionList(state, startLine, endLine, silent) {
  const items = [];
  for (let l = startLine; inLine(state, l) && !isDef(state, l);) {
    let d = l + 1;
    if (d < endLine && state.isEmpty(d)) d++;
    if (!isDef(state, d)) break;
    const defs = [];
    for (;;) {
      const def = definition(state, d, endLine);
      defs.push(def);
      let n = def.end;
      while (n < endLine && state.isEmpty(n)) n++;
      if (!isDef(state, n)) break;
      d = n;
    }
    items.push({ term: lineText(state, l).trim(), line: l, defs });
    for (l = defs.at(-1).end; l < endLine && state.isEmpty(l);) l++;
    if (state.sCount[l] < state.blkIndent) break;
  }
  if (!items.length) return false;
  if (silent) return true;
  const last = items.at(-1).defs.at(-1).end;
  const list = state.push('bullet_list_open', 'ul', 1);
  list.markup = '-';
  list.map = [startLine, last];
  for (const { term, line, defs } of items) {
    state.push('list_item_open', 'li', 1).map = [line, defs.at(-1).end];
    state.push('paragraph_open', 'p', 1).map = [line, line + 1];
    const words = state.push('inline', '', 0);
    words.content = `**${term}**`;
    words.map = [line, line + 1];
    words.children = [];
    state.push('paragraph_close', 'p', -1);
    for (const { line: dl, end, col, at } of defs) {
      // The definition's first line starts after its marker, as markdown-it reads a list item's.
      const { blkIndent } = state;
      const tShift = state.tShift[dl];
      const sCount = state.sCount[dl];
      state.tShift[dl] = at - state.bMarks[dl];
      state.sCount[dl] = col;
      body(state, dl, end, col);
      state.tShift[dl] = tShift;
      state.sCount[dl] = sCount;
      state.blkIndent = blkIndent;
    }
    state.push('list_item_close', 'li', -1);
  }
  state.push('bullet_list_close', 'ul', -1);
  state.line = last;
  return true;
}

// ── tables ─────────────────────────────────────────────────────────────

// Table tokens as markdown-it's own, each cell's align (right, center) in its token's meta.
function pushTable(state, head, rows, aligns, map) {
  state.push('table_open', 'table', 1).map = map;
  const row = (cells, tag) => {
    state.push('tr_open', 'tr', 1);
    aligns.forEach((align, j) => {
      const open = state.push(`${tag}_open`, tag, 1);
      if (align) open.meta = { align };
      const tok = state.push('inline', '', 0);
      tok.content = cells[j] ?? '';
      tok.map = map;
      tok.children = [];
      state.push(`${tag}_close`, tag, -1);
    });
    state.push('tr_close', 'tr', -1);
  };
  if (head) {
    state.push('thead_open', 'thead', 1);
    row(head, 'th');
    state.push('thead_close', 'thead', -1);
  }
  state.push('tbody_open', 'tbody', 1);
  for (const r of rows) row(r, 'td');
  state.push('tbody_close', 'tbody', -1);
  state.push('table_close', 'table', -1);
}

// A simple table's dashed rule: each group's [start, end), two or more groups of two dashes or more; else null.
function dashes(line) {
  if (!/^[ \t]*-[- \t]*$/.test(line)) return null;
  const groups = [...line.matchAll(/-+/g)].map((m) => [m.index, m.index + m[0].length]);
  return groups.length >= 2 && groups.every(([s, e]) => e - s >= 2) ? groups : null;
}

// A simple table's cells in `line`: from each group's start to the next's, the first from 0.
const cellsOf = (line, groups) => groups.map(([s], j) => line.slice(j ? s : 0, j + 1 < groups.length ? groups[j + 1][0] : undefined).trim());

// A column's align from where the words sit on its dashes: flush right only, right; inside both ends, center.
function alignOf(line, groups, j) {
  const [s, e] = groups[j];
  const cell = line.slice(j ? s : 0, j + 1 < groups.length ? groups[j + 1][0] : undefined);
  const lead = cell.length - cell.trimStart().length;
  if (cell.trim() === '') return null;
  const from = (j ? s : 0) + lead;
  const to = (j ? s : 0) + cell.trimEnd().length;
  if (from > s && to === e) return 'right';
  return from > s && to < e ? 'center' : null;
}

// headless: the rule opens it (and must close it); else a head line, then the rule.
const simpleTable = (headless) => (state, startLine, endLine, silent) => {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  let groups = dashes(rawText(state, startLine));
  if (headless !== Boolean(groups)) return false;
  if (!headless) groups = startLine + 1 < endLine && inLine(state, startLine + 1) ? dashes(rawText(state, startLine + 1)) : null;
  if (!groups) return false;
  const rows = [];
  let closed = false;
  let l = startLine + (headless ? 1 : 2);
  for (; inLine(state, l); l++) {
    if (dashes(rawText(state, l))) {
      closed = true;
      l++;
      break;
    }
    rows.push(rawText(state, l));
  }
  if (!rows.length || (headless && !closed) || (closed && inLine(state, l))) return false;
  if (silent) return true;
  const top = headless ? rows[0] : rawText(state, startLine);
  const aligns = groups.map((_, j) => alignOf(top, groups, j));
  pushTable(state, headless ? null : cellsOf(top, groups), rows.map((r) => cellsOf(r, groups)), aligns, [startLine, l]);
  state.line = l;
  return true;
};

const GRID_TOP = /^\+(?:[-:]+\+)+$/;
const GRID_RULE = /^\+(?:[-=:]+\+)+$/;

// A grid cell's words: its lines one run, a blank line between them a hard break.
function gridCell(lines) {
  const paras = [];
  let cur = [];
  for (const t of lines.map((s) => s.trim())) {
    if (t === '') {
      if (cur.length) paras.push(cur.join('\n'));
      cur = [];
    } else cur.push(t);
  }
  if (cur.length) paras.push(cur.join('\n'));
  return paras.join('\\\n');
}

function gridTable(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const top = lineText(state, startLine).trimEnd();
  if (!GRID_TOP.test(top)) return false;
  const edges = [...top.matchAll(/\+/g)].map((m) => m.index);
  const lines = [top];
  for (let l = startLine + 1; inLine(state, l); l++) {
    const t = lineText(state, l).trimEnd();
    if (!(t.startsWith('|') || GRID_RULE.test(t))) break;
    lines.push(t);
  }
  while (lines.length > 1 && !GRID_RULE.test(lines.at(-1))) lines.pop();
  if (lines.length < 3) return false;
  if (silent) return true;
  const rows = [];
  let cur = [];
  let headEnd = -1;
  for (const t of lines.slice(1)) {
    if (!GRID_RULE.test(t)) {
      cur.push(t);
      continue;
    }
    if (cur.length) rows.push(cur);
    cur = [];
    if (t.includes('=') && headEnd < 0) headEnd = rows.length;
  }
  const cells = (row) => edges.slice(0, -1).map((e, j) => gridCell(row.map((t) => t.slice(e + 1, edges[j + 1]))));
  const rule = lines.find((t) => GRID_RULE.test(t) && t.includes('=')) ?? top;
  const aligns = edges.slice(0, -1).map((e, j) => {
    const seg = rule.slice(e + 1, edges[j + 1]);
    return seg.endsWith(':') ? (seg.startsWith(':') ? 'center' : 'right') : null;
  });
  const head = headEnd === 1 ? cells(rows[0]) : null;
  const map = [startLine, startLine + lines.length];
  pushTable(state, head, (head ? rows.slice(1) : rows).map(cells), aligns, map);
  state.line = startLine + lines.length;
  return true;
}

// ── line blocks ────────────────────────────────────────────────────────

const BAR = /^\|(?:[ \t]|$)/;

function lineBlock(state, startLine, endLine, silent) {
  if (!inLine(state, startLine) || !BAR.test(lineText(state, startLine))) return false;
  const lines = [];
  let l = startLine;
  for (; inLine(state, l); l++) {
    const t = lineText(state, l);
    if (BAR.test(t)) lines.push(t.replace(/^\|[ \t]?/, '').trimEnd());
    else if (state.sCount[l] > state.sCount[startLine]) lines[lines.length - 1] += ` ${t.trim()}`;
    else break;
  }
  // A line ending in a bar is a pipe table's row, not a line block.
  if (lines.some((s) => s.endsWith('|'))) return false;
  while (lines.length && lines.at(-1) === '') lines.pop();
  if (!lines.length) return false;
  if (silent) return true;
  state.push('paragraph_open', 'p', 1).map = [startLine, l];
  const tok = state.push('inline', '', 0);
  // Leading spaces are kept, as no-break spaces; each line after the first follows a hard break.
  tok.content = lines.map((s) => s.replace(/^ +/, (sp) => ' '.repeat(sp.length))).join('\\\n');
  tok.map = [startLine, l];
  tok.children = [];
  state.push('paragraph_close', 'p', -1);
  state.line = l;
  return true;
}

// ── citations ──────────────────────────────────────────────────────────

const CITE_KEY = /(?<=^|[\s;])-?@([\p{L}\p{N}_](?:[\p{L}\p{N}_]|[:.#$%&+?<>~/-](?=[\p{L}\p{N}_]))*)/gu;

function citation(state, silent) {
  if (state.src.charCodeAt(state.pos) !== 0x5b) return false;
  const m = /^\[([^[\]\n]*)\]/.exec(state.src.slice(state.pos, state.pos + 1024));
  if (!m) return false;
  const next = state.src[state.pos + m[0].length];
  if (next === '(' || next === '[' || next === ':') return false;
  // A defined reference keeps its link.
  if (state.env?.references && Object.hasOwn(state.env.references, state.md.utils.normalizeReference(m[0].slice(1, -1)))) return false;
  const keys = [...m[1].matchAll(CITE_KEY)].map((k) => k[1]);
  if (!keys.length) return false;
  if (!silent) {
    const tok = state.push('code_inline', 'code', 0);
    tok.content = m[0];
    tok.markup = '`';
    tok.meta = { cite: keys };
  }
  state.pos += m[0].length;
  return true;
}

// Each citation's keys onto env.citations, when the parse has one, as { keys, first, end }: the
// keys in order, once each, and the lines of the blocks that held them, from 0 in the whole text.
function countCitations(state) {
  const seen = state.env?.citations;
  if (!seen) return;
  const base = state.env.base ?? 0;
  for (const tok of state.tokens) {
    if (tok.type !== 'inline' || !Array.isArray(tok.children)) continue;
    for (const c of tok.children) {
      if (c.type !== 'code_inline' || !c.meta?.cite) continue;
      for (const k of c.meta.cite) if (!seen.keys.includes(k)) seen.keys.push(k);
      if (!tok.map) continue;
      seen.first = Math.min(seen.first ?? Infinity, base + tok.map[0]);
      seen.end = Math.max(seen.end ?? 0, base + tok.map[1]);
    }
  }
}

/**
 * The rules, as a markdown-it plugin. None interrupts a paragraph: each starts after a blank line.
 * The div comes before the admonitions (admonition-import.js, used first), so `::: callout-tip` is
 * Quarto's; a table with no head before the rule (`--- ---` is one); a line block after the pipe table.
 */
export function pandoc(md) {
  md.block.ruler.before('hr', 'pandoc_headless_table', simpleTable(true));
  md.block.ruler.after('table', 'pandoc_line_block', lineBlock);
  md.block.ruler.before('admonition', 'pandoc_div', fencedDiv);
  md.block.ruler.before('lheading', 'pandoc_grid_table', gridTable);
  md.block.ruler.before('lheading', 'pandoc_simple_table', simpleTable(false));
  md.block.ruler.before('lheading', 'pandoc_definition_list', definitionList);
  md.inline.ruler.before('link', 'pandoc_citation', citation);
  md.core.ruler.push('pandoc_citations', countCitations);
}
