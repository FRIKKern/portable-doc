// SPDX-License-Identifier: Apache-2.0
// GFM footnote definitions, the `[^name]: text` lines GitHub and Obsidian notes use: import
// reads them into one footnote block at the end of the doc, and each [^name] marker in the text
// whose name has a definition becomes [n], n its note's place in that block. A marker with no
// definition, an escaped one (\[^name]), or one in inline code or a code block, stays as typed.
// (Not yet in the README's From Markdown section, which another change holds.)

import { frontMatter } from './front-matter.js';
import { isMap } from './util.js';

// A definition at the start of a line: [^name]: then its text.
const DEFINITION = /^\[\^([^\s\]]+)\]:[ \t]+(\S.*?)[ \t]*\r?$/u;
// A fence's opening or closing line, in a list item or quote too: its run of ` or ~ and what follows.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/u;
// A marker in the text: [^name], the name as a definition's.
const MARKER = /\[\^([^\s\]]+)\]/gu;
// An escaped marker, \[^name, held as KEPT (the same length, so columns hold) while the text is
// read, as the unescaped text gives no sign of the backslash; numberMarkers puts it back.
const ESCAPED = /\\\[(?=\^[^\s\]]+\\?\])/gu;
const KEPT = '\uE000\uE001';
const KEPT_ALL = /\uE000\uE001/gu;
// A line with each escaped marker as KEPT; a backslash before the escape's own is escaped itself,
// so \\[^a] is a \ then a marker and stays.
const kept = (line) => line.replace(ESCAPED, (m, at) => (line.slice(0, at).match(/\\*$/u)[0].length % 2 ? m : KEPT));

/**
 * `markdown` with each footnote definition line outside a fence and front matter made blank, so
 * notice line numbers hold, and each escaped marker held as KEPT (when there are notes), the notes
 * those lines held, in the order they are defined, and
 * `numbers`: each name to its note's place, from 1 (a name defined twice keeps its first).
 */
export function takeFootnotes(markdown) {
  const numbers = new Map();
  if (typeof markdown !== 'string' || !markdown.includes('[^')) return { markdown, notes: [], numbers };
  const lines = markdown.split('\n');
  const notes = [];
  let fence = null; // the open fence's run, ``` or ~~~ and longer
  for (let i = frontMatter(markdown).lines; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1];
      continue;
    }
    const d = DEFINITION.exec(lines[i]);
    if (!d) {
      if (lines[i].includes('\\[^')) lines[i] = kept(lines[i]);
      continue;
    }
    notes.push({ text: d[2] });
    if (!numbers.has(d[1])) numbers.set(d[1], notes.length);
    lines[i] = '';
  }
  return notes.length ? { markdown: lines.join('\n'), notes, numbers } : { markdown, notes, numbers };
}

/**
 * `value` (imported blocks) with each [^name] in a text node's value that `numbers` holds written
 * [n]. Code, inline or a block, is a 'code' node and is left alone. An escaped marker takeFootnotes
 * kept is put back as typed. What is unchanged is the same object.
 */
export function numberMarkers(value, numbers) {
  if (!numbers.size) return value;
  if (Array.isArray(value)) {
    let out = value;
    for (let i = 0; i < value.length; i++) {
      const next = numberMarkers(value[i], numbers);
      if (next === value[i]) continue;
      if (out === value) out = value.slice();
      out[i] = next;
    }
    return out;
  }
  // A kept escaped marker is \[ again in code, which keeps its backslashes, and [ elsewhere.
  if (typeof value === 'string') return value.includes(KEPT) ? value.replace(KEPT_ALL, '[') : value;
  if (!isMap(value)) return value;
  if (value.type === 'code') {
    const held = typeof value.value === 'string' && value.value.includes(KEPT);
    return held ? { ...value, value: value.value.replace(KEPT_ALL, '\\[') } : value;
  }
  if (value.type === 'text' && typeof value.value === 'string') {
    const text = value.value.replace(MARKER, (m, name) => (numbers.has(name) ? `[${numbers.get(name)}]` : m)).replace(KEPT_ALL, '[');
    return text === value.value ? value : { ...value, value: text };
  }
  let out = value;
  for (const [key, child] of Object.entries(value)) {
    const next = numberMarkers(child, numbers);
    if (next === child) continue;
    if (out === value) out = { ...value };
    out[key] = next;
  }
  return out;
}
