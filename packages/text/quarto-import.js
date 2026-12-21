// SPDX-License-Identifier: Apache-2.0
// Quarto (.qmd): Pandoc Markdown with executable cells. One pass over the lines before the Markdown
// import, each line charged on the import's one meter (import-work.js):
//   --- title, author, date, lang ---   the doc's title and meta, through importMeta; any other top-level
//                                       key (format, jupyter, execute) is a render setting, one notice
//   ```{python} … ```                   a code block of that language; its leading #| option lines come off
//                                       its source: label is the block's id, fig-cap or tbl-cap its caption,
//                                       echo: false one notice. A cell is never run and no output is made up.
//   @sec-x, @fig-x, @tbl-x, ...         a #link to the block with that id, its text the heading or caption
// Callout divs (::: {.callout-note}) and {#sec-x} heading ids are the Markdown import's own
// (pandoc-import.js, heading-attrs.js). Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';

/** The code of the one notice naming the front matter keys that are render settings, not kept. */
export const QUARTO_OPTIONS_DROPPED = 'quarto_options_dropped';
/** The code of the notice that a cell had echo: false: its code is a block all the same. */
export const QUARTO_ECHO_FALSE = 'quarto_echo_false';

const CELL = /^([ \t]*)(`{3,}|~{3,})[ \t]*\{([A-Za-z][\w+.-]*)[^}\n]*\}[ \t]*$/;
const OPEN = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
const OPTION_LINE = /^[ \t]*#\|/;
// The lines below are read in one pass each: a lazy group before trailing spaces, as in /(.*?)[ \t]*$/, tries
// every space of a run once per character before it, a square on a long line. Each regex here only reads up to
// a fixed mark (the colon, the dash, the hashes); the rest of the line is cut by hand (trimSpaces).
const OPTION = /^[ \t]*#\|[ \t]*([\w-]+)[ \t]*:/;
const KEY = /^([A-Za-z][\w-]*)[ \t]*:/;
const ITEM = /^([ \t]+)-([ \t]+)/;
const NAME = /^name[ \t]*:([ \t]*)/;
const HASHES = /^ {0,3}#{1,6}(?=[ \t])/;
const ID_START = /[^\s{}]/;
const ID = /^[^\s{}]+/;
// What `.` never matches, past the \n the lines were split at.
const BREAK = /[\r\u2028\u2029]/;
const REF = /(?<![\w@.\\[-])@((?:fig|tbl|sec|lst|eq|thm|lem|cor|prp|def|exm|exr)-[\w-]*\w)/g;
const FRONT_KEYS = new Set(['title', 'author', 'date', 'lang']);

const unquote = (s) => /^(["'])(.*)\1$/.exec(s)?.[2] ?? s;
const listOrText = (s) => (/^\[.*\]$/.test(s) ? s.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean) : unquote(s));
const keyOf = (lang, value) => `${lang.toLowerCase()}\n${value.split('\n').map((l) => l.trim()).join('\n').trim()}`;
// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

const isSpace = (c) => c === ' ' || c === '\t';
// `s` without the spaces and tabs at its start (from 'start') or end, never shorter than `keep`. Only spaces and
// tabs, as [ \t] reads them: trim() takes every Unicode space.
function trimSpaces(s, from = 'end', keep = 0) {
  if (from === 'start') {
    let i = 0;
    while (i < s.length && isSpace(s[i])) i++;
    return s.slice(i);
  }
  let e = s.length;
  while (e > keep && isSpace(s[e - 1])) e--;
  return s.slice(0, e);
}

// `key: value` (KEY) or `#| key: value` (OPTION) as [line, key, value]: the value without the spaces and tabs
// around it. Null when the line is not one.
function keyed(re, line) {
  const m = re.exec(line);
  if (!m) return null;
  const rest = line.slice(m[0].length);
  return BREAK.test(rest) ? null : [line, m[1], trimSpaces(trimSpaces(rest, 'start'))];
}

// An author item, `- Name` or `- name: Name`, as [line, indent, name]: the name holds no colon and keeps no
// spaces or tabs after it. Null when the line is not one.
function itemOf(line) {
  const m = ITEM.exec(line);
  if (!m) return null;
  const rest = line.slice(m[0].length);
  const named = NAME.exec(rest);
  // A `name:` with nothing after it but spaces is that last space, as the item read it before.
  const value = named ? rest.slice(named[0].length) : rest;
  const spaces = named ? named[1] : m[2];
  if (value) return value.includes(':') ? null : [line, m[1], trimSpaces(value, 'end', 1)];
  return spaces.length > (named ? 0 : 1) ? [line, m[1], spaces.at(-1)] : null;
}

// A heading with an id, `## Words {#id .class}`, as [line, words, id]: the id is the last #name in the braces
// at the line's end, the words what comes before them. Null when the line is not one.
function headingOf(line) {
  const h = HASHES.exec(line);
  if (!h) return null;
  const end = trimSpaces(line);
  const open = end.lastIndexOf('{');
  if (!end.endsWith('}') || open < h[0].length) return null;
  const attrs = end.slice(open + 1, -1);
  if (attrs.includes('}')) return null;
  let at = attrs.length - 2;
  while (at >= 0 && !(attrs[at] === '#' && ID_START.test(attrs[at + 1]))) at--;
  if (at < 0) return null;
  const before = line.slice(h[0].length, open);
  if (!isSpace(before.at(-1))) return null;
  const words = trimSpaces(trimSpaces(before, 'start'));
  if (words ? BREAK.test(words) : before.length < 2) return null;
  return [line, words, ID.exec(attrs.slice(at + 1))[0]];
}

// The front matter from lines[1] on into `front`: its title, author, date and lang, and the other keys'
// names. The index after its closing line, or 0 when there is none (or the meter ran out in it).
function frontOf(lines, meter, front) {
  let key = null;
  let indent = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!charge(meter, line.length + 2)) return 0;
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) return i + 1;
    const top = keyed(KEY, line);
    if (top) {
      key = top[1] === 'authors' ? 'author' : top[1];
      indent = null;
      if (!FRONT_KEYS.has(key)) {
        front.dropped.add(top[1]);
        key = null;
      } else if (top[2] && !/^[|>]/.test(top[2])) front.meta[key] = listOrText(top[2]);
      continue;
    }
    // An author list: `- Name` or `- name: Name` items, not what is nested under them (affiliations).
    const item = key === 'author' && itemOf(line);
    if (item && (indent ?? item[1]) === item[1]) {
      indent = item[1];
      front.meta.author = [front.meta.author ?? []].flat().concat(unquote(item[2]));
    }
  }
  return 0;
}

/**
 * A Quarto document's text as { doc, notices }, by the rules above; the rest is readMarkdown's, on the
 * same meter (`limits` as readMarkdown's). Where the meter runs out, the rest of the text is kept as
 * plain text with the budget notice. Never throws.
 */
export function fromQuarto(text, limits) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/\r\n?/g, '\n').split('\n');
  const front = { meta: {}, dropped: new Set() };
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const refs = []; // the indexes in `out` of lines that may hold a reference
  const targets = new Map(); // id -> { caption }: a heading's text, or a cell
  const cells = new Map(); // keyOf(lang, source) -> the cells with that source, in order
  let fence = null; // the open fence: { char, len, cell }
  let options = null; // the cell whose #| lines are being read
  const close = () => {
    const cell = fence.cell;
    fence = null;
    if (!cell || (!cell.label && !cell.caption && !cell.hidden)) return;
    const key = keyOf(cell.lang, cell.source.join('\n'));
    if (cells.has(key)) cells.get(key).push(cell);
    else cells.set(key, [cell]);
  };
  let n = lines[0]?.trimEnd() === '---' ? frontOf(lines, meter, front) : 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    if (!charge(meter, line.length + 2)) break;
    if (options && OPTION_LINE.test(line)) {
      const o = keyed(OPTION, line);
      const value = o && unquote(o[2]);
      if (o?.[1] === 'label' && value) {
        options.label = value;
        if (!targets.has(value)) targets.set(value, options);
      } else if ((o?.[1] === 'fig-cap' || o?.[1] === 'tbl-cap') && value) options.caption = value;
      else if (o?.[1] === 'echo' && value === 'false') options.hidden = true;
      continue;
    }
    options = null;
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) close();
      else fence.cell?.source.push(line);
      out.push({ md: line, at: n + 1 });
      continue;
    }
    const cell = CELL.exec(line);
    if (cell) {
      options = { lang: cell[3], line: n + 1, source: [] };
      fence = { char: cell[2][0], len: cell[2].length, cell: options };
      out.push({ md: `${cell[1]}${cell[2]}${cell[3]}`, at: n + 1 });
      continue;
    }
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) fence = { char: open[1][0], len: open[1].length, cell: null };
    const heading = !open && headingOf(line);
    if (heading && !targets.has(heading[2])) targets.set(heading[2], { caption: heading[1] });
    if (!open && line.includes('@')) refs.push(out.length);
    out.push({ md: line, at: n + 1 });
  }
  if (fence && n === lines.length) close();
  for (const i of refs) {
    const line = out[i].md;
    if (!charge(meter, line.length + 2)) break;
    const spans = codeSpans(line);
    out[i].md = line.replace(REF, (ref, id, at) => {
      const target = targets.get(id);
      if (!target || spans.some(([s, e]) => at >= s && at < e)) return ref;
      return `[${(target.caption ?? id).replace(/[\\[\]]/g, '\\$&')}](#${id})`;
    });
  }
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1].at : k.line - handed + n } : k);
  const notices = front.dropped.size ? [{ code: QUARTO_OPTIONS_DROPPED, path: '/blocks', line: 1, keys: [...front.dropped], fix: 'render settings are not part of the doc' }] : [];
  for (const k of placeCells(read.blocks, cells, meter)) notices.push(k);
  for (const k of read.notices) notices.push(back(k));
  const { title, ...meta } = front.meta;
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { doc, notices };
}

// Each code block read from a cell with options gets its label as id (unless a block has that id) and its
// caption; one notice per echo: false cell. Every node walked and block matched is charged on the meter.
function placeCells(blocks, cells, meter) {
  if (!cells.size) return [];
  const used = new Set();
  const found = [];
  const stack = [[blocks, '/blocks']];
  while (stack.length && charge(meter, 16)) {
    const [v, path] = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], `${path}/${i}`]);
    } else if (v && typeof v === 'object') {
      if (typeof v.type === 'string' && typeof v.id === 'string') used.add(v.id);
      if (v.type === 'code' && typeof v.value === 'string') found.push([v, path]);
      for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object') stack.push([x, `${path}/${k}`]);
    }
  }
  const notices = [];
  for (const [block, path] of found) {
    if (!charge(meter, block.value.length + 2)) break;
    const cell = cells.get(keyOf(block.lang ?? '', block.value))?.shift();
    if (!cell) continue;
    if (cell.label && !Object.hasOwn(block, 'id') && !used.has(cell.label)) {
      block.id = cell.label;
      used.add(cell.label);
    }
    if (cell.caption) block.caption = cell.caption;
    if (cell.hidden) notices.push({ code: QUARTO_ECHO_FALSE, path, line: cell.line, fix: 'the cell is kept as code; Quarto hid its source with echo: false' });
  }
  return notices;
}
