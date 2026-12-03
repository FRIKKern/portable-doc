// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor or ./other.json#anchor value shows where it goes, the
// target heading's text, its level and the first 30 words of its section (toExcerpt with section), or a
// block id's block and its first words; a name nothing has gets "no such heading" and the closest anchor.
// Work limit: another file is read only when it is a relative .json path that exists and is under
// MAX_DOC_BYTES, and one request reads at most that one file.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt, toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { isRelative, target } from './commands/links.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { model } from './lsp-navigate.js';
import { offsetAt } from './lsp-text.js';
import { distance } from './shared.js';

const WORDS = 30;

/** A .json file's text when it is a file under MAX_DOC_BYTES; else undefined. */
export function readDoc(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

const words = (text) => text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
const clipWords = (text) => {
  const all = words(text);
  return all.slice(0, WORDS).join(' ') + (all.length > WORDS ? '…' : '');
};
// Text safe in a Markdown hover: its Markdown punctuation escaped.
const plain = (s) => s.replace(/[\\`*_[\]<>#|]/g, '\\$&');

/** What an anchor names in `doc`: the heading or block, with its words, as Markdown; or "no such heading" and the closest name. */
function describe(doc, anchor) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const heads = outline(blocks);
  const keys = anchors(heads);
  let head = heads.find((h) => h.id === anchor);
  let block;
  if (!head) {
    eachBlock(blocks, (b, p) => {
      if (!block && typeof b.id === 'string' && b.id === anchor) block = { b, p };
    });
  }
  if (!head && !block) head = heads[keys.indexOf(anchor)];
  if (head) {
    let excerpt = '';
    // toExcerpt's section takes a top-level heading's /blocks/N; a nested heading shows no words.
    if (/^\/blocks\/\d+$/.test(head.path)) {
      try {
        excerpt = toExcerpt(doc, { words: WORDS, section: head.path });
      } catch {
        excerpt = '';
      }
    }
    return `**${plain(head.text || '(no text)')}** · heading level ${head.level}${excerpt ? `\n\n${plain(excerpt)}` : ''}`;
  }
  if (block) {
    const text = clipWords(toPlainText([block.b]));
    return `**${plain(block.b.type ?? 'untyped')}** block · id ${plain(anchor)}${text ? `\n\n${plain(text)}` : ''}`;
  }
  // The closest name by edit distance, case ignored; the first of a tie.
  let near;
  let best = Infinity;
  for (const name of anchorsOf(doc)) {
    const d = distance(anchor.toLowerCase(), name.toLowerCase());
    if (d < best) [near, best] = [name, d];
  }
  return `no such heading or block id ${plain(`#${anchor}`)}${near === undefined ? '' : `; the closest is ${plain(`#${near}`)}`}`;
}

/**
 * The hover for a link value at `position` in `text`, the doc at `file` (null when it has none); null off a link.
 * `read(path)` reads another doc's text (undefined when it cannot); it is called at most once per request.
 */
export function linkHover(text, position, file, read = readDoc) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const m = model(text);
  if (!m) return null;
  const offset = offsetAt(text, m.starts, position);
  const link = m.links.find((l) => offset >= l.start && offset <= l.end);
  if (!link || link.anchor === '') return null;
  let doc = m.doc;
  let where = null;
  if (link.file !== null) {
    const name = link.wiki ? link.file : target(link.href);
    if (!file || !isRelative(link.file) || !/\.json$/i.test(name)) return null;
    const there = read(path.resolve(path.dirname(file), name));
    if (there === undefined) return null;
    const other = model(there);
    if (!other) return null;
    doc = other.doc;
    where = name;
  }
  const value = describe(doc, link.anchor);
  return { contents: { kind: 'markdown', value: where === null ? value : `${value}\n\nin ${plain(where)}` }, range: m.range(link.start, link.end) };
}
