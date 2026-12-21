// SPDX-License-Identifier: Apache-2.0
// A heading's trailing {#id}, the form toMarkdown's headingIds writes and Hugo, Pandoc and
// kramdown use: import takes it off the heading's text and makes it the heading's id. The
// fromMarkdown and readMarkdown the package exports, and round-trip mode reads back with.

import { numberMarkers, takeFootnotes } from './footnote-import.js';
import { readMarkdown as readBody } from './from-markdown.js';
import { isMap } from './util.js';

// A brace block ending the text after spaces or tabs: ' {#name}', Pandoc's ' {#name .class key=value}'
// or kramdown's ' {: #name}'. attrId says whether its inside is attributes with one #name.
// One #name (no space or brace in it), .class or key=value (a value in double quotes may hold spaces).
const ATTR = /[ \t]*(?:#([^\s{}]+)|\.[^\s{}"#.=]+|[^\s{}"#.=]+=(?:"[^"\n]*"|[^\s{}"]+))(?=[ \t]|$)/uy;

/**
 * The brace block ending `text` after spaces or tabs, its inside holding no brace or line break, as { index, inner }:
 * where its spaces start and its inside without a leading ':'; null when there is none. One pass back from the end,
 * so a long run of spaces before no brace block costs its length once, not its length squared.
 */
function trailingAttrs(text) {
  if (!text.endsWith('}')) return null;
  const open = text.lastIndexOf('{');
  let index = open;
  while (index > 0 && (text[index - 1] === ' ' || text[index - 1] === '\t')) index--;
  if (index === open) return null;
  const inner = text.slice(open + 1, -1);
  if (inner.includes('}') || inner.includes('\n')) return null;
  return { index, inner: inner.startsWith(':') ? inner.slice(1) : inner };
}

/** The one #name in an attribute block's inside, or null when it has none, two, or a part that is no attribute. */
function attrId(inner) {
  const body = inner.trimEnd();
  let id = null;
  for (let at = 0; at < body.length; at = ATTR.lastIndex) {
    ATTR.lastIndex = at;
    const m = ATTR.exec(body);
    if (!m || (m[1] !== undefined && id !== null)) return null;
    if (m[1] !== undefined) id = m[1];
  }
  return id;
}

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

/** A heading with no id whose last text node ends in an attribute block with a #name: with that id and without the block, unless `ids` holds it. */
function withId(h, ids) {
  if (Object.hasOwn(h, 'id') || !Array.isArray(h.content)) return h;
  const last = h.content.at(-1);
  if (!isMap(last) || last.type !== 'text' || typeof last.value !== 'string') return h;
  const block = trailingAttrs(last.value);
  const id = block && attrId(block.inner);
  if (!id || ids.has(id)) return h;
  const value = last.value.slice(0, block.index);
  const content = value === '' ? h.content.slice(0, -1) : [...h.content.slice(0, -1), { ...last, value }];
  if (!content.length) return h;
  ids.add(id);
  return { ...h, id, content };
}

/** `value` with each heading's trailing {#id} (or attribute block's #id) taken as its id, in document order; what is unchanged is the same object. */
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
 * Imported blocks with each heading's trailing ' {#name}' (or ' {#name .class}', ' {: #name}') taken off its last text node and set as
 * its id. A heading that has an id keeps it and its text; a name an earlier heading, or any block
 * in the doc, already has as its id stays as text, so ids stay unique.
 */
export const headingAttrs = (blocks) => walk(blocks, blockIds(blocks));

/** from-markdown.js's readMarkdown, its blocks through headingAttrs, [^name] markers numbered, then a footnote block of the [^name]: lines. Never throws. */
export function readMarkdown(markdown, limits) {
  const { markdown: body, notes, numbers, kept } = takeFootnotes(markdown);
  const read = readBody(body, limits);
  const blocks = numberMarkers(headingAttrs(read.blocks), numbers, kept);
  return { ...read, blocks: notes.length ? [...blocks, { type: 'footnote', notes }] : blocks };
}

/** GFM Markdown as PortableDoc blocks that pass @portable-doc/validate: readMarkdown's blocks. Never throws. */
export const fromMarkdown = (markdown) => readMarkdown(markdown).blocks;
