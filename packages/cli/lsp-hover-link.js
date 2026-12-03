// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor or ./other.json#anchor shows the heading it lands on,
// its level and the first 30 words of its section (toExcerpt with section), or "no such heading" with the
// closest anchor. Another file is read only when it is a relative .json path that is there and at most
// MAX_DOC_BYTES, and at most one other file is read per request.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { pointerOffsets } from './check-sarif.js';
import { anchorsOf } from './doc-anchors.js';
import { fragment, isRelative, target } from './commands/links.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { closest, isRenderable } from './shared.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// The fields that hold a link's address, as lsp-links.js reads them (src and poster are media, not links).
const ADDRESS = new Set(['href', 'url']);
const EXCERPT_WORDS = 30;
const escaped = (text) => text.replace(/[\\`*_[\]<>#|]/g, '\\$&');

/** The doc at `file`, read with `readFile` when it is a file at most MAX_DOC_BYTES that parses as a doc; else null. */
function otherDoc(file, readFile) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_DOC_BYTES) return null;
    const parsed = parseText(String(readFile(file, 'utf8')));
    return parsed && isRenderable(parsed.doc) ? parsed.doc : null;
  } catch {
    return null;
  }
}

/** The hover text for the #`name` in `doc`; `where` names another file. Null when it names a block id that is not a heading. */
function headingText(doc, name, where) {
  const headings = outline(Array.isArray(doc) ? doc : doc.blocks);
  const ids = anchors(headings);
  const at = ids.indexOf(name);
  if (at === -1) {
    if (anchorsOf(doc).has(name)) return null;
    const near = closest(name, ids);
    return `No such heading #${escaped(name)}${where}${near === undefined ? '' : `; the closest is #${escaped(near)}`}`;
  }
  const h = headings[at];
  let excerpt = '';
  try {
    excerpt = toExcerpt(doc, { words: EXCERPT_WORDS, section: h.path });
  } catch {
    excerpt = '';
  }
  return `**${escaped(h.text || '(no text)')}** (h${h.level})${where}${excerpt === '' ? '' : `\n\n${escaped(excerpt)}`}`;
}

/**
 * The hover for a link address at `position` in `text` (the doc at `file`, null when it is not on disk):
 * a #anchor in this doc, or a relative .json path's #anchor in that file. Null anywhere else.
 * `readFile` reads the other file; it is called at most once.
 */
export function linkHover(text, position, file, readFile = fs.readFileSync) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - shift;
  for (const [pointer, start] of pointerOffsets(body)) {
    if (body[start] !== '"' || offset <= start || !ADDRESS.has(pointer.slice(pointer.lastIndexOf('/') + 1))) continue;
    const end = valueEnd(body, start);
    if (offset >= end) continue;
    const href = JSON.parse(body.slice(start, end));
    const name = fragment(href);
    if (name === '') return null;
    let value;
    if (href.startsWith('#')) value = headingText(doc, name, '');
    else if (file && isRelative(href) && /\.json$/i.test(target(href))) {
      const other = otherDoc(path.resolve(path.dirname(file), target(href)), readFile);
      value = other === null ? null : headingText(other, name, ` in ${escaped(target(href))}`);
    }
    if (!value) return null;
    return { contents: { kind: 'markdown', value }, range: { start: positionAt(starts, start + 1 + shift), end: positionAt(starts, end - 1 + shift) } };
  }
  return null;
}
