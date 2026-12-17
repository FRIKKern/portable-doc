// SPDX-License-Identifier: Apache-2.0
// The import's work, counted from the Markdown text alone, before any parse, so every
// importer that reads the same text cuts it at the same line.
//
// The text is first normalized as markdown-it 15 does before it parses (its core rule
// 'normalize', src/rules_core/normalize.ts: /\r\n?/g to "\n", then /\0/g to U+FFFD), and
// split at "\n" as its StateBlock does. So "\n", "\r\n" and a lone "\r" each end a line,
// and a NUL counts as the three bytes of U+FFFD. The count, the long-line rule and the line
// numbers in notices all see these lines.
//
// Per line:
//   blank   = empty, or only spaces and tabs;
//   prefix  = its leading container markers (`>`, `-` `+` `*` or 1 to 9 digits and `.` or `)`,
//             a list marker followed by a space, a tab or the line end) and the spaces and
//             tabs among them; m = the markers, w = the spaces and tabs in columns, a tab
//             to the next tab stop of 4, as markdown-it counts them;
//   depth D = m + floor(w / 2). A blank line takes the depth before it, and a line right
//             after a non-blank line takes at least that line's depth (it may be lazy);
//             a reopened fence carries its synthetic prefix's depth through to its first
//             line of code, including any blank lines before it;
//   colons  = the `:::` admonitions open around it (admonition-import.js), each one more
//             read of its lines: a line whose text after its prefix opens one (`:::type`)
//             opens it for the lines after, and a line of only as many colons or more, with
//             no markers before it, closes the last one open;
//   cost    = (D + colons + 1) × (2 + its UTF-8 bytes): one scan of the line and its line
//             end for each container it may sit in, and one at the top. Synthetic lines
//             are charged before a part that uses them is emitted.
// The work is the sum. It is never below what markdown-it does to parse the same lines
// (the import-work test shows it), so an import within IMPORT_WORK.budget is bounded.
//
// Two rules cut the text, and what they cut is kept as plain text, every word:
// - A line longer than IMPORT_WORK.lineBytes (and not blank) is never parsed. The text
//   before it is read as a document, so the containers open there close; the line is one
//   top-level paragraph, as typed; the text after it is read afresh. It is charged its bytes
//   once, and the depth starts again at 0. Inside an open code fence that the line belongs
//   to, the text after it reopens the fence and its containers if the code continues.
// - Where the running sum passes IMPORT_WORK.budget, that line and every line after it are
//   one top-level paragraph, whitespace collapsed. The sum starts from what the passes before
//   the parse (Liquid, Pandoc, MDX) spent on the import's meter (WorkMeter below), and a pass that
//   ran out of budget cuts the same way from the line where it stopped.
// The budget gives at most one notice per document: its first line and how many lines it cut.
// The line rule gives one per run of cut lines (cut lines with consecutive numbers; any line not
// cut ends a run, and a fence opened again after a cut line does not): its first line and how many,
// up to MAX_LINE_NOTICES runs. One more notice stands for every run after those.

import { COLON_CLOSE, COLON_OPEN } from './admonition-import.js';
import { parser } from './from-markdown-inline.js';
import { numberText } from './number-text.js';

/**
 * The import's limits and the notice it gives past them. lineBytes is the pack's value; null
 * until it lands. An ordinary 500 kB document uses at most a third of the budget
 * (ordinary-work.test.mjs).
 */
export const IMPORT_WORK = Object.freeze({ budget: 16_000_000, lineBytes: null, notice: 'import_work_spent' });

/**
 * The limits one import runs under: IMPORT_WORK, with each limit the caller gives over it. What
 * the caller leaves out comes from IMPORT_WORK: a missing budget would never cut, and a missing
 * notice code would name nothing. A limit given as undefined counts as left out, so an options
 * object built from an unset variable keeps the default. So does a budget that is not a number or
 * is NaN (Number() of an unset variable): 'work > NaN' is never true, so it would never cut.
 * Reading a given limit may throw, and so may this; the importers call it where they catch.
 */
export function importLimits(given) {
  const limits = { ...IMPORT_WORK };
  for (const [key, value] of Object.entries(given ?? {})) {
    if (value === undefined || (key === 'budget' && (typeof value !== 'number' || Number.isNaN(value)))) continue;
    limits[key] = value;
  }
  return limits;
}

/**
 * One import's work, counted as it goes. Every importer and every pass before the Markdown parse
 * (Liquid, Pandoc, MDX) draws from the one meter its import makes, so the import as a whole, not
 * only the parse, stays within `limits.budget`. spend(n) adds n and says whether the work is still
 * within the budget; `over` says it is not. `stop` is where a pass ran out: the line (from 0) of
 * the text it hands on from which the rest is kept as plain text, Infinity while none has.
 */
class WorkMeter {
  constructor(limits) {
    this.limits = limits;
    this.spent = 0;
    this.stop = Infinity;
  }

  spend(n) {
    this.spent += n;
    return this.spent <= this.limits.budget;
  }

  get over() {
    return this.spent > this.limits.budget;
  }

  /** The meter as it is now, for a read that may be undone (a pass that falls back). */
  mark() {
    return { spent: this.spent, stop: this.stop };
  }

  undo(mark) {
    this.spent = mark.spent;
    this.stop = mark.stop;
  }
}

/** True for a meter workMeter made. */
export const isWorkMeter = (v) => v instanceof WorkMeter;

/**
 * The meter for one import from the caller's limits (merged over IMPORT_WORK by importLimits), or
 * `given` itself when it is a meter already: an importer that hands its text on to another (readMdx
 * to readMarkdown, fromOutliner to readMarkdown) hands its meter on too. May throw as importLimits does.
 */
export const workMeter = (given) => (isWorkMeter(given) ? given : new WorkMeter(importLimits(given)));

/**
 * The work a table cell costs an import, charged on its meter before a table is built: an importer
 * makes each cell, empty or not, a cell of the doc (and the Markdown reader three tokens), about
 * what 64 bytes of text cost. So a table of more cells than the budget holds is never built.
 */
export const CELL_WORK = 64;

/**
 * workMeter for an importer that never throws: should reading the caller's limits throw, the
 * import runs under IMPORT_WORK as if none were given.
 */
export function meterFor(given) {
  try {
    return workMeter(given);
  } catch {
    return workMeter();
  }
}

/**
 * The notice an importer gives where its work passed the budget: the same code and shape as
 * readMarkdown's budget notice. `path` is the plain paragraph the rest of the text went to, `line`
 * (from 1) its first source line and `lines` how many lines from it were kept as plain text.
 */
export const budgetNotice = (meter, path, line, lines) => ({ code: meter.limits.notice, rule: 'budget', path, line, lines: Math.max(1, lines) });

/**
 * The most run notices a text gets from the line rule. Runs can be as many as cut lines, and a
 * notice each outweighed the text itself. Past this bound one LINE_NOTICES_CAPPED notice counts
 * the rest, so the line notices are at most MAX_LINE_NOTICES + 1.
 */
export const MAX_LINE_NOTICES = 1000;

/** The code of that last line notice: the first line it covers, how many runs and how many lines. */
export const LINE_NOTICES_CAPPED = 'import_line_notices_capped';

const SP = (ch) => ch === 32 || ch === 9;
const isBlank = (line) => {
  for (let i = 0; i < line.length; i++) if (!SP(line.charCodeAt(i))) return false;
  return true;
};
/** UTF-8 bytes of `line`, as TextEncoder makes them (a lone surrogate is U+FFFD, 3 bytes); no Node global, so it runs in a browser. */
function bytes(line) {
  let n = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < line.length && (line.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** The text as markdown-it's core rule 'normalize' leaves it. */
export const normalize = (markdown) => markdown.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD');

/** A list marker's end in `line` at `i` (the index after it), or -1. */
function listMarker(line, i) {
  const end = (j) => j >= line.length || SP(line.charCodeAt(j));
  const ch = line.charCodeAt(i);
  if ((ch === 45 || ch === 43 || ch === 42) && end(i + 1)) return i + 1;
  let j = i;
  while (j < line.length && j - i < 9 && line.charCodeAt(j) >= 48 && line.charCodeAt(j) <= 57) j++;
  if (j > i && (line.charCodeAt(j) === 46 || line.charCodeAt(j) === 41) && end(j + 1)) return j + 1;
  return -1;
}

/**
 * The prefix of `line`: m markers, w whitespace columns (a tab to the next stop of 4), `at` where the text after
 * it starts, and its containers in order as `{ quote: true }` or `{ col }`, a list item's
 * least content column (its marker's end plus one), columns counted with tab stops of 4.
 */
export function prefix(line) {
  let i = 0;
  let m = 0;
  let w = 0;
  let col = 0;
  const containers = [];
  for (;;) {
    while (i < line.length && SP(line.charCodeAt(i))) {
      const width = line.charCodeAt(i++) === 9 ? 4 - (col % 4) : 1;
      w += width;
      col += width;
    }
    if (line.charCodeAt(i) === 62) {
      m++;
      i++;
      col++;
      containers.push({ quote: true });
      continue;
    }
    const end = listMarker(line, i);
    if (end === -1) return { m, w, at: i, containers };
    m++;
    col += end - i;
    i = end;
    containers.push({ col: col + 1 });
  }
}

function indentFrom(line, at, col = 0, tabOffset = 0) {
  while (at < line.length && SP(line.charCodeAt(at))) {
    col += line.charCodeAt(at++) === 9 ? 4 - ((col + tabOffset) % 4) : 1;
  }
  return { at, col };
}

/** A quote starts a new content column after its marker and one optional space. */
function afterQuote(line, at, col, tabOffset) {
  const next = line.charCodeAt(at);
  const base = col + 1 + Number(SP(next));
  // A tab immediately after `>` can supply the optional space and leave columns of indentation.
  if (next === 32 || (next === 9 && (base + tabOffset) % 4 === 0)) at++;
  return { ...indentFrom(line, at, 0, base + tabOffset), tabOffset: base };
}

/** The line's position after the containers it continues. Lookahead leaves empty items alone. */
function continued(line, containers, consume = true) {
  let { at, col } = indentFrom(line, 0);
  let tabOffset = 0;
  let base = 0;
  let matched = 0;
  for (const c of containers) {
    if (c.quote) {
      if (line.charCodeAt(at) !== 62) break;
      ({ at, col, tabOffset } = afterQuote(line, at + 1, col, tabOffset));
      base = 0;
    } else {
      if (col < c.col && at < line.length) break;
      if (c.empty && at === line.length) break;
      if (consume) c.empty = false;
      base = c.col;
    }
    matched++;
  }
  return { at, col, tabOffset, base, matched };
}

/** The range of possible starts of a thematic break. */
function thematicStarts(line) {
  let at = line.length - 1;
  while (SP(line.charCodeAt(at))) at--;
  const marker = line[at];
  if (marker !== '-' && marker !== '*' && marker !== '_') return null;
  let count = 0;
  let through = -1;
  while (at >= 0) {
    if (line[at] === marker) {
      count++;
      if (count === 3) through = at;
    } else if (!SP(line.charCodeAt(at))) break;
    at--;
  }
  return through === -1 ? null : { from: at + 1, through };
}

/** Follow explicit quote and list markers until reaching text or indented code. */
function enterContainers(line, containers, pos, paragraphDepth) {
  let { at, col, tabOffset, base, matched } = pos;
  containers.length = matched;
  const thematic = thematicStarts(line);
  while (at < line.length && col - base < 4) {
    const from = col;
    if (line.charCodeAt(at) === 62) {
      containers.push({ quote: true, from, marker: '> ' });
      ({ at, col, tabOffset } = afterQuote(line, at + 1, col, tabOffset));
      base = 0;
      continue;
    }
    const end = listMarker(line, at);
    if (end === -1) break;
    if (thematic && at >= thematic.from && at <= thematic.through) break;
    const marker = line.slice(at, end);
    const markerCol = col + end - at;
    const content = indentFrom(line, end, markerCol, tabOffset);
    const empty = content.at === line.length;
    // Only an ordered item starting at one or a nonempty bullet can interrupt a paragraph.
    if (containers.length === paragraphDepth && (empty || (marker.length > 1 && Number(marker.slice(0, -1)) !== 1))) break;
    ({ at, col } = content);
    const padding = col - markerCol;
    base = markerCol + (empty || padding > 4 ? 1 : padding);
    containers.push({ col: base, from, marker, empty });
  }
  return { at, indent: col - base, thematic: thematic && at >= thematic.from && at <= thematic.through };
}

/** Recreate list items whose markers were on earlier lines. The fence stays at its own indent. */
function replayOpener(fence, containers, anchor) {
  const { line, at, indent, matched } = fence;
  if (!containers.some((c, i) => i < matched && !c.quote)) return [line];
  const head = [];
  let col = 0;
  for (const c of containers) {
    // A quote resets the column. Put it at the list's content column so its indent
    // does not become padding after the synthetic list marker.
    const from = c.quote && col > 0 ? col : c.from;
    head.push(' '.repeat(from - col), c.marker);
    if (c.quote) {
      col = 0;
    } else {
      head.push(' '.repeat(c.col - c.from - c.marker.length));
      col = c.col;
    }
  }
  // A list marker on the fence line would absorb extra indentation into the item's content
  // column. A reference definition sets the item's column without adding a block or text.
  if (!containers.at(-1).quote && indent > 0) return [head.join('') + anchor(), line];
  return [head.join('') + ' '.repeat(indent) + line.slice(at)];
}

/** Pick a reference label that cannot match any source link, including across line breaks. */
function replayAnchor(markdown) {
  const numbers = new Set(markdown.match(/[0-9]+/g));
  let n = 0;
  let label = numberText(n);
  while (numbers.has(label)) label = numberText(++n);
  return `[${label}]: <>`;
}

/** Charge every synthetic line and carry its depth into the rest of the new part. */
function measureReplay(lines) {
  let depth = 0;
  let cost = 0;
  for (const line of lines) {
    const { m, w } = prefix(line);
    depth = Math.max(depth, m + Math.floor(w / 2));
    cost += (depth + 1) * (2 + bytes(line));
  }
  return { lines, depth, cost };
}

/** A fence opener at `at`: { char, len }, or null. */
function opener(line, at) {
  const ch = line[at];
  if (ch !== '`' && ch !== '~') return null;
  let len = 0;
  while (line[at + len] === ch) len++;
  if (len < 3 || (ch === '`' && line.indexOf('`', at + len) !== -1)) return null;
  return { char: ch, len };
}

/** Whether `line` from its first nonblank has the closing marker, followed only by whitespace. */
function closes(line, at, fence) {
  let len = 0;
  while (line[at + len] === fence.char) len++;
  return len >= fence.len && isBlank(line.slice(at + len));
}

/** Ask markdown-it's silent block rules whether this line interrupts the current block. */
function interrupts(line, pos, context) {
  if (pos.col - pos.base >= 4) return false;
  const { block } = parser;
  const state = new block.State(line.slice(pos.at), parser, {}, []);
  state.parentType = context;
  return block.ruler.getRules(context).some((rule) => rule(state, 0, state.lineMax, true));
}

function missingQuote(containers, { matched }) {
  return matched < containers.length && containers.some((c, i) => i >= matched && c.quote);
}

function lazyLine(line, containers, pos) {
  // An outdented list marker can end a paragraph in either kind of container.
  return pos.matched < containers.length && pos.at < line.length
    && !interrupts(line, pos, 'blockquote');
}

// In markdown-it the table rule comes first in the paragraph terminator chain.
const [tableRule] = parser.block.ruler.getRules('paragraph');

function startsTable(line, at, indent, next, containers, lineBytes) {
  if (indent >= 4 || !next || next.length > lineBytes || !line.includes('|', at)) return false;
  const pos = continued(next, containers, false);
  if (pos.matched !== containers.length || pos.col - pos.base >= 4) return false;
  // A matching delimiter and its container prefixes are ASCII, so its length counts its bytes.
  const delimiter = next[pos.at];
  if (delimiter !== '|' && delimiter !== '-' && delimiter !== ':') return false;
  const state = new parser.block.State(`${line.slice(at)}\n${next.slice(pos.at)}`, parser, {}, []);
  return tableRule(state, 0, state.lineMax, true);
}

const HTML_BLANK = /^$/;
const HTML_ENDS = [
  [/^<(script|pre|style|textarea)(?=\s|>|$)/i, /<\/(script|pre|style|textarea)>/i],
  [/^<!--/, /-->/],
  [/^<\?/, /\?>/],
  [/^<![A-Za-z]/, />/],
  [/^<!\[CDATA\[/, /\]\]>/],
];

function htmlBlockEnd(line, at, inParagraph) {
  if (line[at] !== '<') return null;
  // Only HTML block types 1–6 interrupt a paragraph. Outside a paragraph,
  // the block rules also recognize standalone tags (type 7).
  if (inParagraph) {
    if (!interrupts(line, { at, col: 0, base: 0 }, 'paragraph')) return null;
  } else {
    const { block } = parser;
    const state = new block.State(line.slice(at), parser, {}, []);
    block.ruler.getRules('').some((rule) => rule(state, 0, state.lineMax, false));
    if (state.tokens[0]?.type !== 'html_block') return null;
  }
  const content = line.slice(at);
  return HTML_ENDS.find(([start]) => start.test(content))?.[1] ?? HTML_BLANK;
}

/** The last line of a complete reference definition, or -1. */
function referenceEnd(content, n, nextContent) {
  let i = 1;
  let length = 0;
  let nonblank = false;
  // A label can continue across nonblank lines. Count its source code points,
  // including escapes and line breaks, without assembling the label.
  for (;;) {
    let escaped = false;
    for (; i < content.length;) {
      const ch = content[i];
      if (!escaped && ch === '[') return -1;
      if (!escaped && ch === ']') break;
      if (++length > 999) return -1;
      nonblank ||= !/\s/.test(ch);
      escaped = !escaped && ch === '\\';
      i += content.codePointAt(i) > 0xffff ? 2 : 1;
    }
    if (i < content.length) break;
    if (++length > 999) return -1;
    content = nextContent(++n);
    if (!content) return -1;
    i = 0;
  }
  if (!nonblank || content[i + 1] !== ':') return -1;

  const { parseLinkDestination, parseLinkTitle } = parser.helpers;
  let { at: start } = indentFrom(content, i + 2);
  if (start === content.length) {
    content = nextContent(++n);
    start = 0;
  }
  const dest = parseLinkDestination(content, start, content.length);
  if (!dest.ok) return -1;
  const { at } = indentFrom(content, dest.pos);
  const sameLine = at < content.length;
  if (sameLine && at === dest.pos) return -1;

  let end = sameLine ? n : n + 1;
  if (!sameLine) content = nextContent(end);
  let title = parseLinkTitle(content, sameLine ? at : 0, content.length);
  while (title.can_continue) {
    content = nextContent(++end);
    if (!content) break;
    // A new unescaped opener of the same kind ends this scan. Keep only the
    // delimiter state so the scanner does no repeated copying of the title.
    title.str = '';
    title = parseLinkTitle(content, 0, content.length, title);
  }
  if (title.ok && isBlank(content.slice(title.pos))) return end;
  return sameLine ? -1 : n;
}

/**
 * The text's plan: { work, parts, notices }. `parts` are, in order, { read: text, line } to parse
 * as a document, `line` the source line (from 0) its first line stands for, and
 * { plain: text, rule, line } to keep as one top-level paragraph, `line` its first source line
 * (from 0). `notices` are { rule, line, lines } in source order, `line` counted from 1: one 'line'
 * per run of lines past lineBytes for the first MAX_LINE_NOTICES runs, then one { rule: 'line',
 * line, lines, runs, cut } for every later run. In every notice `lines` is the length of its range,
 * `line` to `line + lines - 1`: for that last one, its first cut line to the last, with `runs` runs
 * and `cut` cut lines inside. So the line notices are at most MAX_LINE_NOTICES + 1, and the run
 * notices' `lines` plus its `cut` add up to every cut line. At most one 'budget' (the lines from
 * where the work passed the budget). `stop` (from 0) is where a pass before the parse ran out of
 * the budget (WorkMeter): from that line on the text is cut as from where the work passes the budget.
 */
export function planText(markdown, limits = IMPORT_WORK, stop = Infinity) {
  const lines = normalize(markdown).split('\n');
  // A text that ends with a newline splits to a last "" that markdown-it never reads as a line.
  const counted = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const parts = [];
  const notices = [];
  // One notice per run of cut lines: a line cut right after the last one cut extends its run.
  // Past MAX_LINE_NOTICES runs, `rest` takes every later cut line. Only the budget's notice can
  // follow a line notice, and no line is cut after it, so a run goes on in notices.at(-1).
  let runs = 0;
  let lastCut = -2;
  let rest = null;
  const cut = (n) => {
    const goesOn = n === lastCut + 1;
    lastCut = n;
    if (rest) {
      rest.lines = n + 1 - rest.line + 1;
      rest.cut++;
      if (!goesOn) rest.runs++;
    } else if (goesOn) notices.at(-1).lines++;
    else if (runs >= MAX_LINE_NOTICES) notices.push((rest = { rule: 'line', line: n + 1, lines: 1, runs: 1, cut: 1 }));
    else {
      runs++;
      notices.push({ rule: 'line', line: n + 1, lines: 1 });
    }
  };
  let read = [];
  let start = 0;
  const flush = () => {
    if (read.length) parts.push({ read: read.join('\n'), line: start });
    read = [];
  };
  let work = 0;
  let spent = false;
  let before = 0;
  let afterBlank = true;
  const containers = [];
  let fence = null; // { char, len, line, at, indent, matched, replay }
  let paragraphDepth = -1;
  let skipThrough = -1; // lines already recognized as a reference or table delimiter
  let inTable = false;
  let htmlEnd = null;
  const nextLine = (n) => (n + 1 < stop ? lines[n + 1] : undefined);
  const nextReferenceContent = (n) => {
    const line = lines[n];
    if (n >= stop || line === undefined || line.length > limits.lineBytes || bytes(line) > limits.lineBytes) return '';
    const pos = continued(line, containers, false);
    if (pos.at === line.length) return '';
    // A reference can take an outdented line in a list. A missing quote marker
    // requires the line to pass the blockquote's own continuation rules.
    const context = missingQuote(containers, pos) ? 'blockquote' : 'reference';
    const table = context === 'reference'
      && startsTable(line, pos.at, pos.col - pos.base, nextLine(n), containers, limits.lineBytes);
    return table || interrupts(line, pos, context) ? '' : line.slice(pos.at);
  };
  let anchor;
  let resumeAt = -1;
  const colons = []; // the colons of each ::: admonition open, innermost last
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const blank = isBlank(line);
    const size = bytes(line);
    const long = limits.lineBytes !== null && !blank && size > limits.lineBytes;
    let pos = !spent && limits.lineBytes !== null ? continued(line, containers) : null;
    const inside = fence && pos && pos.matched === containers.length;
    const closing = inside && pos.col - pos.base < 4 && closes(line, pos.at, fence);
    const skipClose = closing && resumeAt !== -1;
    if (!inside || closing) {
      fence = null;
      if (resumeAt !== -1) {
        containers.length = 0;
        if (!skipClose) pos = continued(line, containers);
      }
      resumeAt = -1;
    }
    let replay = null;
    let cost;
    if (long) {
      cost = size;
      before = 0;
      afterBlank = true;
      colons.length = 0; // the text after it is read afresh
      if (!fence) containers.length = 0;
      paragraphDepth = -1;
      inTable = false;
      htmlEnd = null;
    } else {
      const p = prefix(line);
      if (resumeAt !== -1) {
        // The next part starts at the replayed opener. Its depth carries through the
        // buffered blank lines and the first line of code just like an ordinary opener.
        before = Math.max(before, fence.replay.depth);
        afterBlank = false;
        if (pos.at < line.length) replay = fence.replay;
      }
      const D = blank ? before : afterBlank ? p.m + Math.floor(p.w / 2) : Math.max(p.m + Math.floor(p.w / 2), before);
      cost = (D + colons.length + 1) * (2 + size) + (replay?.cost ?? 0);
      before = D;
      afterBlank = blank;
      const rest = line.slice(p.at);
      const open = COLON_OPEN.exec(rest);
      const close = !open && p.m === 0 && COLON_CLOSE.exec(rest);
      if (open) colons.push(open[1].length);
      else if (close && colons.length && close[1].length >= colons.at(-1)) colons.pop();
      if (pos && !inside && n > skipThrough) {
        const htmlLine = htmlEnd && pos.matched === containers.length
          && (htmlEnd !== HTML_BLANK || pos.at < line.length);
        if (!htmlLine || htmlEnd.test(line.slice(pos.at))) htmlEnd = null;
        // The table rule uses blockquote terminators, including any list marker.
        inTable &&= pos.matched === containers.length && pos.at < line.length && pos.col - pos.base < 4
          && !interrupts(line, pos, 'blockquote');
        // Lazy text keeps the list or quote's paragraph open for explicitly continued lines.
        if (!htmlLine && !inTable && !(paragraphDepth === containers.length && lazyLine(line, containers, pos))) {
          const { at, indent, thematic } = enterContainers(line, containers, pos, paragraphDepth);
          const content = line.slice(at);
          const inParagraph = pos.matched === containers.length && paragraphDepth === containers.length;
          inTable = startsTable(line, at, indent, nextLine(n), containers, limits.lineBytes);
          const f = !inTable && indent < 4 && opener(line, at);
          if (f) fence = { ...f, line, at, indent, matched: pos.matched, replay: null };
          if (inTable) skipThrough = n + 1;
          else if (!inParagraph && indent < 4 && content[0] === '[') {
            skipThrough = referenceEnd(content, n, nextReferenceContent);
          }
          const html = indent < 4 && n > skipThrough ? htmlBlockEnd(line, at, inParagraph) : null;
          if (html && !html.test(content)) htmlEnd = html;
          // Only a paragraph in these same containers can become a Setext heading.
          const setext = inParagraph && /^(?:=+|-+)[ \t]*$/.test(content);
          // Four columns of indentation start code only when there is no paragraph to continue.
          const paragraph = indent >= 4 ? inParagraph : !f && !thematic && !html && !setext && n > skipThrough
            && !/^#{1,6}(?:[ \t]|$)/.test(content);
          paragraphDepth = content && paragraph ? containers.length : -1;
        }
      }
    }
    if (!spent && (work + cost > limits.budget || n >= stop)) {
      spent = true;
      flush();
      const rest = lines.slice(n).join('\n').replace(/\s+/g, ' ').trim();
      if (rest) parts.push({ plain: rest, rule: 'budget', line: n });
      if (n < counted) notices.push({ rule: 'budget', line: n + 1, lines: counted - n });
    }
    work += cost;
    if (spent) continue;
    if (long) {
      flush();
      parts.push({ plain: line, rule: 'line', line: n });
      cut(n);
      if (fence) fence.replay ??= measureReplay(replayOpener(fence, containers, () => (anchor ??= replayAnchor(markdown))));
      resumeAt = fence ? n : -1;
    } else if (!skipClose) {
      if (resumeAt !== -1) {
        if (!replay) continue;
        // Put the opening fence at the cut line so the lines after it keep their numbers.
        start = resumeAt + 1 - replay.lines.length;
        for (const synthetic of replay.lines) read.push(synthetic);
        for (let i = resumeAt + 1; i < n; i++) read.push(lines[i]);
        resumeAt = -1;
      }
      if (!read.length) start = n;
      read.push(line);
    }
  }
  flush();
  return { work, parts, notices };
}
