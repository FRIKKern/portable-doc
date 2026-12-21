// SPDX-License-Identifier: Apache-2.0
// GFM footnote definitions, the `[^name]: text` lines GitHub and Obsidian notes use: import
// reads them into one footnote block at the end of the doc, and each [^name] marker in the text
// whose name has a definition becomes [n], n its note's place in that block. A marker with no
// definition, or in inline code or a code block, stays as typed, as the README's From Markdown
// section says; so does an escaped one, \[^name\], plain text on GitHub.

import { frontMatter } from './front-matter.js';
import { isMap } from './util.js';

// A definition at the start of a line: [^name]: then its text, read by definition() below.
// A fence's opening or closing line, in a list item or quote too: its run of ` or ~ and what follows.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/u;
// A name, a definition's and a marker's: a run of anything but white space (\s, every one of them
// in the BMP, so one UTF-16 unit at a time reads it as /\s/u does) and ]. nameEnd(s, i) is where
// the run from i stops. Both are read by hand, not by a regex: a regex tried again at each start
// reads the same run again, a square on a line of many [^ and no ].
const SPACE = /\s/u;
const nameEnd = (s, i) => {
  while (i < s.length && s[i] !== ']' && !SPACE.test(s[i])) i++;
  return i;
};
// What `.` does not match: a definition's text holds none of them, but for one \r that ends the line.
const BREAKS = new Set(['\n', '\r', '\u2028', '\u2029']);

/**
 * A definition line, `[^name]:`, at least one space or tab, then text from a non-space character,
 * as [name, text]: the text without the spaces and tabs at its end, nor a \r that ends the line.
 * Null for any other line, as /^\[\^([^\s\]]+)\]:[ \t]+(\S.*?)[ \t]*\r?$/u reads it, in one pass; but
 * `[^name]:` with only blanks after it is [name, ''], a note takeFootnotes keeps only when lines below go on it.
 */
function definition(line) {
  if (!line.startsWith('[^')) return null;
  const end = nameEnd(line, 2);
  if (end === 2 || line[end] !== ']' || line[end + 1] !== ':') return null;
  let i = end + 2;
  while (line[i] === ' ' || line[i] === '\t') i++;
  let stop = line.endsWith('\r') ? line.length - 1 : line.length;
  // Nothing after the colon: a note whose words all sit on the indented lines below, as [name, ''].
  if (i >= stop) return [line.slice(2, end), ''];
  if (i === end + 2 || SPACE.test(line[i])) return null;
  for (let k = i; k < stop; k++) if (BREAKS.has(line[k])) return null;
  while (line[stop - 1] === ' ' || line[stop - 1] === '\t') stop--;
  return [line.slice(2, end), line.slice(i, stop)];
}

// A line that opens a block of its own (a list item, quote, heading, fence or HTML) once its indent is off.
const OPENS_BLOCK = /^(?:[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|>|#{1,6}(?:[ \t]|$)|`{3}|~{3}|<)/u;

/**
 * A line that goes on a definition's note, as GitHub reads one: indented four columns or more (a tab
 * to the next multiple of four), its words from a non-space character and opening no block, as those
 * words without the blanks around them, nor a \r that ends the line. Null for any other line: a blank
 * one, one less indented, or one holding a break `.` does not match.
 */
function continuation(line) {
  let col = 0;
  let i = 0;
  for (; line[i] === ' ' || line[i] === '\t'; i++) col = line[i] === '\t' ? col + 4 - (col % 4) : col + 1;
  if (col < 4) return null;
  let stop = line.endsWith('\r') ? line.length - 1 : line.length;
  for (let k = i; k < stop; k++) if (BREAKS.has(line[k])) return null;
  while (stop > i && SPACE.test(line[stop - 1])) stop--;
  const words = line.slice(i, stop);
  return words === '' || SPACE.test(words[0]) || OPENS_BLOCK.test(words) ? null : words;
}

/**
 * `s` with each marker, [^name] (the name as a definition's), whose name `numbers` holds written
 * [n]: the leftmost first, as a global replace finds them. A [^ whose run ends in no ] has no
 * marker, and neither has a [^ inside that run (its run ends there too), so the scan goes on past it.
 */
function replaceMarkers(s, numbers) {
  let out = '';
  let last = 0;
  for (let p = s.indexOf('[^'); p !== -1; ) {
    const end = nameEnd(s, p + 2);
    if (end > p + 2 && s[end] === ']') {
      const name = s.slice(p + 2, end);
      if (numbers.has(name)) {
        out += `${s.slice(last, p)}[${numbers.get(name)}]`;
        last = end + 1;
      }
      p = s.indexOf('[^', end + 1);
    } else p = s.indexOf('[^', Math.max(p + 1, end));
  }
  return last === 0 ? s : out + s.slice(last);
}

// An escaped marker's start, \[^ after no backslash or an escaped one: plain text, as on GitHub.
const ESCAPED = /(?<!\\)((?:\\\\)*\\\[)\^/gu;
// What stands for that ^ while the text is read, one UTF-16 unit as ^ is, so columns hold.
// numberMarkers puts the ^ back, in every string of the blocks (a link's address encodes it). A
// source that already holds it is read as before.
const KEEP = '\uE000';
const KEPT = /\uE000|%EE%80%80/gu;

/**
 * `markdown` with each footnote definition line outside a fence and front matter made blank, so
 * notice line numbers hold, and each escaped marker's ^ held out of numberMarkers' reach; the notes
 * those lines held, in the order they are defined; `numbers`: each name to its note's place, from 1
 * (a name defined twice keeps its first); and, with notes, `kept`: whether an escaped marker's ^ is held.
 */
export function takeFootnotes(markdown) {
  const numbers = new Map();
  if (typeof markdown !== 'string' || !markdown.includes('[^')) return { markdown, notes: [], numbers };
  const keep = !markdown.includes(KEEP) && !/%EE%80%80/iu.test(markdown);
  let kept = false;
  const lines = markdown.split('\n');
  const notes = [];
  let fence = null; // the open fence's run, ``` or ~~~ and longer
  for (let i = frontMatter(markdown).lines; i < lines.length; i++) {
    // A \r that ends the line is no part of a fence: `.` does not match it, so it is cut off first.
    const f = FENCE.exec(lines[i].endsWith('\r') ? lines[i].slice(0, -1) : lines[i]);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1];
      continue;
    }
    const found = definition(lines[i]);
    // A definition with no words on its own line is one only when an indented line below gives them.
    const d = found && (found[1] !== '' || (i + 1 < lines.length && continuation(lines[i + 1]) !== null)) ? found : null;
    if (!d) {
      const line = keep ? lines[i].replace(ESCAPED, `$1${KEEP}`) : lines[i];
      if (line !== lines[i]) [lines[i], kept] = [line, true];
      continue;
    }
    // GitHub reads each indented line right under a definition as more of its note's words.
    let text = d[1];
    lines[i] = '';
    for (let more; i + 1 < lines.length && (more = continuation(lines[i + 1])) !== null; ) {
      text += text === '' ? more : ` ${more}`;
      lines[++i] = '';
    }
    notes.push({ text });
    if (!numbers.has(d[0])) numbers.set(d[0], notes.length);
  }
  return notes.length ? { markdown: lines.join('\n'), notes, numbers, kept } : { markdown, notes, numbers };
}

/**
 * `value` (imported blocks) with each [^name] in a text node's value that `numbers` holds written
 * [n], and, when `kept`, each escaped marker's ^ back as typed. Code, inline or a block, is a
 * 'code' node and its markers are left alone. What is unchanged is the same object.
 */
export function numberMarkers(value, numbers, kept = false) {
  if (!numbers.size) return value;
  if (typeof value === 'string') return kept ? value.replace(KEPT, '^') : value;
  if (Array.isArray(value)) {
    let out = value;
    for (let i = 0; i < value.length; i++) {
      const next = numberMarkers(value[i], numbers, kept);
      if (next === value[i]) continue;
      if (out === value) out = value.slice();
      out[i] = next;
    }
    return out;
  }
  if (!isMap(value)) return value;
  if (value.type === 'text' && typeof value.value === 'string') {
    const numbered = replaceMarkers(value.value, numbers);
    const text = numberMarkers(numbered, numbers, kept);
    return text === value.value ? value : { ...value, value: text };
  }
  let out = value;
  for (const [key, child] of Object.entries(value)) {
    const next = numberMarkers(child, numbers, kept);
    if (next === child) continue;
    if (out === value) out = { ...value };
    out[key] = next;
  }
  return out;
}

// A marker as numberMarkers writes it: [n], n a note's place in the doc's footnote block.
const NUMBERED = /\[(\d{1,4})\]/gu;

// Each text node in `value` and its JSON pointer from `at`; footnote blocks (a note's words are no
// marker) and code, a block or inline, left out.
function eachText(value, at, visit) {
  if (Array.isArray(value)) return value.forEach((v, i) => eachText(v, `${at}/${i}`, visit));
  if (!isMap(value) || value.type === 'footnote' || value.type === 'code') return;
  if (value.type === 'text' && typeof value.value === 'string') return visit(value, at);
  for (const [key, child] of Object.entries(value)) eachText(child, `${at}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, visit);
}

/**
 * Each [n] marker in a text node of `blocks`, as numberMarkers writes them, in document order:
 * { n, at }, `at` the text node's JSON pointer under /blocks. Code is a 'code' node and is left
 * out, inline or a block, and so are the footnote blocks' own notes.
 */
export function footnoteMarkers(blocks) {
  const out = [];
  eachText(blocks, '/blocks', (node, at) => {
    for (const m of node.value.matchAll(NUMBERED)) if (Number(m[1]) >= 1) out.push({ n: Number(m[1]), at });
  });
  return out;
}

/** `blocks`' footnote block, the first at the top as the writers read it, with its place: { block, index }, or null. */
export function footnoteBlock(blocks) {
  const index = Array.isArray(blocks) ? blocks.findIndex((b) => isMap(b) && b.type === 'footnote' && Array.isArray(b.notes)) : -1;
  return index === -1 ? null : { block: blocks[index], index };
}

/** Writes each [n] marker in a text node of `blocks` whose n `renumber` maps as [renumber.get(n)], in place; footnote blocks and code left alone. */
export function renumberMarkers(blocks, renumber) {
  eachText(blocks, '', (node) => {
    node.value = node.value.replace(NUMBERED, (m, n) => (renumber.has(Number(n)) ? `[${renumber.get(Number(n))}]` : m));
  });
}
