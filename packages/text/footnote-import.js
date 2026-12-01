// SPDX-License-Identifier: Apache-2.0
// GFM footnote definitions, the `[^name]: text` lines GitHub and Obsidian notes use: import
// reads them into one footnote block at the end of the doc. The [^name] markers in the text
// stay as typed.

import { frontMatter } from './front-matter.js';

// A definition at the start of a line: [^name]: then its text.
const DEFINITION = /^\[\^([^\s\]]+)\]:[ \t]+(\S.*?)[ \t]*\r?$/u;
// A fence's opening or closing line, in a list item or quote too: its run of ` or ~ and what follows.
const FENCE = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/u;

/**
 * `markdown` with each footnote definition line outside a fence and front matter made blank, so
 * notice line numbers hold, and the notes those lines held, in the order they are defined.
 */
export function takeFootnotes(markdown) {
  if (typeof markdown !== 'string' || !markdown.includes('[^')) return { markdown, notes: [] };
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
    if (!d) continue;
    notes.push({ text: d[2] });
    lines[i] = '';
  }
  return notes.length ? { markdown: lines.join('\n'), notes } : { markdown, notes };
}
