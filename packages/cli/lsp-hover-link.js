// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor or relative ./other.json#anchor shows the heading it
// names (its text and level) and the first 30 words of its section, as toExcerpt with section reads them;
// a block id shows that block's type and first words; a name nothing has says "no such heading" and the
// closest anchor. Another file is read only when it is a relative .json path that exists and is at most
// MAX_DOC_BYTES, and at most one other file is read per request. Web addresses get nothing.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { fragment, isRelative, target } from './commands/links.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { linkModel } from './lsp-links.js';
import { closest, isRenderable, parseDoc } from './shared.js';

const WORDS = 30;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const within = (r, p) => (p.line > r.start.line || (p.line === r.start.line && p.character >= r.start.character)) && (p.line < r.end.line || (p.line === r.end.line && p.character <= r.end.character));

/** The doc at `file`, or null when it is not a file, is over MAX_DOC_BYTES or is not a doc. */
export function readLinkedDoc(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_DOC_BYTES) return null;
    const parsed = parseDoc(file, fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return !parsed.failure && isRenderable(parsed.doc) ? parsed.doc : null;
  } catch {
    return null;
  }
}

const excerpt = (doc, options) => {
  try {
    return toExcerpt(doc, { words: WORDS, ...options });
  } catch {
    return '';
  }
};

/** The words a hover on a link to `name` in `doc` shows. */
export function targetText(doc, name) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const ids = anchors(heads);
  const at = heads.findIndex((h, i) => h.id === name || ids[i] === name);
  if (at !== -1) {
    const words = excerpt(doc, { section: heads[at].id ?? ids[at] });
    return `${heads[at].text} · heading level ${heads[at].level}${words ? `\n\n${words}` : ''}`;
  }
  let block;
  eachBlock(blocks, (b) => {
    if (block === undefined && b?.id === name) block = b;
  });
  if (block !== undefined) {
    const words = excerpt([block], {});
    return `${typeof block.type === 'string' ? block.type : 'a'} block "${name}"${words ? `\n\n${words}` : ''}`;
  }
  const near = closest(name, anchorsOf(doc));
  return `no such heading "#${name}"${near === undefined ? '' : `; the closest is "#${near}"`}`;
}

/**
 * The hover for `position` in `text` (the doc at `file`, null when unsaved) when it is on a link value:
 * { contents, range }, else null. `read(file)` reads a linked doc (readLinkedDoc), called at most once.
 */
export function linkHover(text, position, file, read = readLinkedDoc) {
  const m = linkModel(text);
  const link = m?.links.find((l) => within(l.range, position));
  if (!link) return null;
  const name = fragment(link.href);
  if (name === '') return null;
  let doc;
  if (link.href.startsWith('#')) doc = m.doc;
  else if (file && isRelative(link.href) && /\.json$/i.test(target(link.href))) {
    const at = path.resolve(path.dirname(file), target(link.href));
    if (!fs.existsSync(at)) return null;
    doc = read(at);
  }
  if (!doc) return null;
  return { contents: { kind: 'plaintext', value: targetText(doc, name) }, range: link.range };
}
