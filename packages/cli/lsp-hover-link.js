// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor or ./other.json#anchor shows the heading it lands on
// (its text and level) and the first words of that heading's section, as toExcerpt cuts them; a name no
// heading or block id has says so, with the closest one. Another file is read only when the link is a
// relative .json path that is there and under MAX_DOC_BYTES, and at most one file is read per hover.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { fragment, isRelative, target } from './commands/links.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { closest, isRenderable, parseDoc } from './shared.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const EXCERPT_WORDS = 30;
// The fields that hold an address, as lsp-links.js reads them.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const code = (text) => `\`${text.replace(/`/g, "'")}\``;

/** The text of the .json doc at `file`, or null when it is not a file or is over MAX_DOC_BYTES. */
export function readLinked(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
}

/** The address string `offset` falls in: { href, from, to } with from and to its quotes' offsets in `body`; null when none. */
function addressAt(body, offset) {
  for (const [pointer, start] of pointerOffsets(body)) {
    if (body[start] !== '"' || !ADDRESS.has(pointer.slice(pointer.lastIndexOf('/') + 1))) continue;
    const end = valueEnd(body, start);
    if (offset < start || offset > end) continue;
    try {
      return { href: JSON.parse(body.slice(start, end)), from: start, to: end };
    } catch {
      return null;
    }
  }
  return null;
}

/** The words a hover shows for `name` in `doc`: its heading and opening words, a block id's type, or no such heading with the closest name. */
export function landing(doc, name, where) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const ids = anchors(heads);
  const at = heads.findIndex((h, i) => h.id === name || ids[i] === name);
  if (at !== -1) {
    const h = heads[at];
    // toExcerpt's section takes a top-level heading; a nested one shows its heading alone.
    const top = /^\/blocks\/\d+$/.exec(h.path);
    let words = '';
    try {
      if (top) words = toExcerpt(doc, { words: EXCERPT_WORDS, section: h.path });
    } catch {
      words = ''; // a section the text writer cannot read shows its heading alone
    }
    return `**${h.text === '' ? '(no text)' : h.text}** (h${h.level})${where}${words === '' ? '' : `\n\n${words}`}`;
  }
  let block;
  eachBlock(blocks, (b) => {
    if (block === undefined && b?.id === name) block = b;
  });
  if (block !== undefined) return `A ${code(String(block.type))} block with id ${code(name)}${where}`;
  const near = closest(name, anchorsOf(doc));
  return `No such heading ${code(`#${name}`)}${where}${near === undefined ? '' : `; the closest is ${code(`#${near}`)}`}`;
}

/**
 * The hover for a link at `position` in `text`: a #anchor looked up in this doc, a relative .json path
 * (from `file`'s folder) read with `read` and looked up there; null on anything else.
 */
export function linkHover(text, position, file, read = readLinked) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const found = addressAt(body, offsetAt(text, starts, position) - shift);
  if (!found || typeof found.href !== 'string') return null;
  const { href } = found;
  const range = { start: positionAt(starts, found.from + shift), end: positionAt(starts, found.to + shift) };
  const name = fragment(href);
  let value;
  if (href.startsWith('#')) {
    if (name === '') return null;
    value = landing(doc, name, ' in this doc');
  } else if (file && isRelative(href) && /\.json$/i.test(target(href))) {
    const there = path.resolve(path.dirname(file), target(href));
    const other = read(there);
    if (other === null) return null;
    const linked = parseDoc(there, other);
    if (linked.failure || !isRenderable(linked.doc)) return null;
    const where = ` in ${code(target(href))}`;
    value = name === '' ? `${code(target(href))}, ${outline(blocksOf(linked.doc)).length} headings` : landing(linked.doc, name, where);
  } else return null;
  return { contents: { kind: 'markdown', value }, range };
}
