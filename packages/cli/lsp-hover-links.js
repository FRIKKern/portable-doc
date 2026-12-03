// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor, or a relative .json path with one, shows the heading it
// lands on (its text and level) and the first EXCERPT_WORDS words of its section, as toExcerpt with section
// writes them; an anchor that names nothing says "no such heading" and names the closest anchor. Another doc
// is read only when the link is a relative .json path that is there and at most MAX_DOC_BYTES, and one hover
// reads at most that one file.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { pointerOffsets } from './check-sarif.js';
import { eachBlock, outline } from './commands/outline.js';
import { fragment, isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { distance, isRenderable, parseDoc } from './shared.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

export const EXCERPT_WORDS = 30;
// The fields that hold an address, as lsp-links.js reads them.
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const md = (s) => s.replace(/[\\`*_[\]<>#|~]/g, '\\$&');

/** The other doc a relative .json `href` names from `file`, parsed; null when it is not there, too big or not a doc. */
function readLinked(file, href) {
  if (!file || !isRelative(href) || !/\.json$/i.test(target(href))) return null;
  const at = path.resolve(path.dirname(file), target(href));
  try {
    const stat = fs.statSync(at);
    if (!stat.isFile() || stat.size > MAX_DOC_BYTES) return null;
    const parsed = parseDoc(at, fs.readFileSync(at, 'utf8'));
    return !parsed.failure && isRenderable(parsed.doc) ? parsed.doc : null;
  } catch {
    return null;
  }
}

/** The words of the section a heading at `p` (an outline path) opens: its siblings up to the next heading of its level or higher. */
function excerptAt(blocks, p) {
  const cut = p.lastIndexOf('/');
  let list = { blocks };
  for (const step of p.slice(1, cut).split('/')) list = list !== null && typeof list === 'object' && Object.hasOwn(list, step) ? list[step] : undefined;
  if (!Array.isArray(list)) return '';
  try {
    return toExcerpt({ blocks: list }, { words: EXCERPT_WORDS, section: `/blocks/${p.slice(cut + 1)}` });
  } catch {
    return '';
  }
}

/** The hover text for anchor `name` in `doc`: its heading and opening words, a block id's type, or no such heading with the closest. */
function describe(doc, name, where) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const ids = anchors(heads);
  const i = ids.indexOf(name);
  if (i !== -1) {
    const words = excerptAt(blocks, heads[i].path);
    return `**${md(heads[i].text || '(no text)')}** · h${heads[i].level}${where}${words ? `\n\n${md(words)}` : ''}`;
  }
  let type;
  eachBlock(blocks, (b) => {
    if (type === undefined && b.id === name) type = b.type;
  });
  if (type !== undefined) return `block id \`${name}\` · ${md(type)}${where}`;
  const names = [...new Set(ids)];
  eachBlock(blocks, (b) => typeof b.id === 'string' && b.id.trim() !== '' && names.push(b.id));
  let best;
  let near = Infinity;
  for (const n of names) {
    const d = distance(name, n);
    if (d < near) [best, near] = [n, d];
  }
  return `no such heading \`#${name}\`${where}${best === undefined ? '' : `; the closest is \`#${best}\``}`;
}

/**
 * The hover for `position` in `text`, the doc at `file`, when it is on a link's address that is a #anchor or a
 * relative .json path with a #anchor: { contents, range }, else null.
 */
export function linkHover(text, position, file) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - shift;
  const under = Array.isArray(doc) ? '/' : '/blocks/';
  for (const [pointer, start] of pointerOffsets(body)) {
    if (!pointer.startsWith(under) || body[start] !== '"' || !ADDRESS.has(pointer.slice(pointer.lastIndexOf('/') + 1))) continue;
    const end = valueEnd(body, start);
    if (offset < start || offset > end) continue;
    const href = JSON.parse(body.slice(start, end));
    const name = fragment(href);
    if (name === '') return null;
    const other = href.startsWith('#') ? doc : readLinked(file, href);
    if (!other) return null;
    const where = other === doc ? '' : ` in ${md(target(href))}`;
    return { contents: { kind: 'markdown', value: describe(other, name, where) }, range: { start: positionAt(starts, start + shift), end: positionAt(starts, end + shift) } };
  }
  return null;
}
