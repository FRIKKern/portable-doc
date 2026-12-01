// SPDX-License-Identifier: Apache-2.0
// A heading's trailing {#id}, the form toMarkdown's headingIds writes and Hugo, Pandoc and
// kramdown use: import takes it off the heading's text and makes it the heading's id. The
// fromMarkdown and readMarkdown the package exports, and round-trip mode reads back with.

import { takeFootnotes } from './footnote-import.js';
import { readMarkdown as readBody } from './from-markdown.js';
import { isMap } from './util.js';

// ' {#name}' ending the text: spaces or tabs, then a name with no space or brace in it.
const TRAILING_ID = /[ \t]+\{#([^\s{}]+)\}$/u;

/** Every non-empty block id in `value`, as validate counts them (a fence's blocks bring ids). Iterative. */
function blockIds(value) {
  const ids = new Set();
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      for (const child of v) stack.push(child);
    } else if (isMap(v)) {
      if (typeof v.type === 'string' && typeof v.id === 'string' && v.id !== '') ids.add(v.id);
      for (const child of Object.values(v)) stack.push(child);
    }
  }
  return ids;
}

/** A heading with no id whose last text node ends in {#name}: with that id and without it, unless `ids` holds it. */
function withId(h, ids) {
  if (Object.hasOwn(h, 'id') || !Array.isArray(h.content)) return h;
  const last = h.content.at(-1);
  if (!isMap(last) || last.type !== 'text' || typeof last.value !== 'string') return h;
  const m = TRAILING_ID.exec(last.value);
  if (!m || ids.has(m[1])) return h;
  const value = last.value.slice(0, m.index);
  const content = value === '' ? h.content.slice(0, -1) : [...h.content.slice(0, -1), { ...last, value }];
  if (!content.length) return h;
  ids.add(m[1]);
  return { ...h, id: m[1], content };
}

/** `value` with each heading's trailing {#id} taken as its id, in document order; what is unchanged is the same object. */
function walk(value, ids) {
  if (Array.isArray(value)) {
    let out = value;
    for (let i = 0; i < value.length; i++) {
      const next = walk(value[i], ids);
      if (next === value[i]) continue;
      if (out === value) out = value.slice();
      out[i] = next;
    }
    return out;
  }
  if (!isMap(value)) return value;
  let out = value;
  for (const [key, child] of Object.entries(value)) {
    const next = walk(child, ids);
    if (next === child) continue;
    if (out === value) out = { ...value };
    out[key] = next;
  }
  return out.type === 'heading' ? withId(out, ids) : out;
}

/**
 * Imported blocks with each heading's trailing ' {#name}' taken off its last text node and set as
 * its id. A heading that has an id keeps it and its text; a name an earlier heading, or any block
 * in the doc, already has as its id stays as text, so ids stay unique.
 */
export const headingAttrs = (blocks) => walk(blocks, blockIds(blocks));

/** from-markdown.js's readMarkdown, its blocks through headingAttrs, then a footnote block of the [^name]: lines. Never throws. */
export function readMarkdown(markdown, limits) {
  const { markdown: body, notes } = takeFootnotes(markdown);
  const read = readBody(body, limits);
  const blocks = headingAttrs(read.blocks);
  return { ...read, blocks: notes.length ? [...blocks, { type: 'footnote', notes }] : blocks };
}

/** GFM Markdown as PortableDoc blocks that pass @portable-doc/validate: readMarkdown's blocks. Never throws. */
export const fromMarkdown = (markdown) => readMarkdown(markdown).blocks;
