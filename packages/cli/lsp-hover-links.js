// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: on a #anchor (or ./other.json#anchor, or [[page#heading]]) value,
// the heading it names with its level and the first words of its section (toExcerpt with section), or the
// block it names by id; on an anchor that names nothing, "no such heading" with the closest anchor there is.
// Work limit: a doc over MAX_DOC_BYTES gets no hover, another doc is read only when it is a relative .json
// path that exists and is at most MAX_DOC_BYTES, and one hover reads at most that one other file.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt, toPlainText } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { eachBlock, outline } from './commands/outline.js';
import { target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { anchorsOf } from './doc-anchors.js';
import { model } from './lsp-navigate.js';
import { offsetAt, parseText } from './lsp-text.js';
import { distance, isRenderable } from './shared.js';

export const EXCERPT_WORDS = 30;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// Markdown's own marks in a heading's or a block's words, escaped so the hover shows them as written.
const md = (s) => s.replace(/[\\`*_[\]<>#|]/g, '\\$&');
// Words inside a code span, where markdown escapes nothing: a backtick becomes a quote so the span holds.
const code = (s) => `\`${s.replace(/`/g, "'")}\``;

/** Another doc's text from disk: undefined when it is missing, not a file or over MAX_DOC_BYTES. */
export function readDoc(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

/** The block `anchor` names in `doc` (a wikilink's heading words slugged too): { block, path, heading } (heading { text, level } or null), else null. */
function named(doc, anchor, wiki) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  let path;
  eachBlock(blocks, (b, p) => {
    if (path === undefined && typeof b.id === 'string' && b.id === anchor) path = p;
  });
  if (path === undefined) {
    const keys = anchors(heads);
    const at = keys.indexOf(anchor) >= 0 || !wiki ? keys.indexOf(anchor) : keys.indexOf(slug(anchor));
    if (at >= 0) path = heads[at].path;
  }
  if (path === undefined) return null;
  let block;
  eachBlock(blocks, (b, p) => {
    if (block === undefined && p === path) block = b;
  });
  const head = heads.find((h) => h.path === path);
  return { block, path, heading: head ? { text: head.text, level: head.level } : null };
}

/** The hover's words for the block `anchor` names in `doc`, or "no such heading" with the closest anchor. */
function described(doc, anchor, wiki, where) {
  const hit = named(doc, anchor, wiki);
  if (!hit) {
    let near;
    let best = Infinity;
    for (const name of anchorsOf(doc)) {
      const d = distance(anchor.toLowerCase(), name.toLowerCase());
      if (d < best) [near, best] = [name, d];
    }
    return `No such heading: ${code(`#${anchor}`)}${where}${near === undefined ? ', and it has no headings or block ids' : `; the closest is ${code(`#${near}`)}`}`;
  }
  if (!hit.heading) {
    const words = toExcerpt([hit.block], { words: EXCERPT_WORDS });
    return `The ${md(String(hit.block?.type ?? 'untyped'))} block at ${code(hit.path)}${where}${words ? `\n\n${md(words)}` : ''}`;
  }
  // A top-level heading's section is the blocks under it; a nested one shows its heading alone.
  const top = /^\/blocks\/\d+$/.test(hit.path);
  const words = top ? toExcerpt(doc, { words: EXCERPT_WORDS, section: hit.path }) : '';
  const title = `**${md(hit.heading.text || '(no text)')}** · h${hit.heading.level}${where}`;
  return words ? `${title}\n\n${md(words)}` : title;
}

/**
 * The hover for a link at `position` in `text`, the doc at `file` (null when it has none): where it goes,
 * as { contents, range }, else null. `read(file)` gives another doc's text, undefined when it cannot.
 */
export function linkHover(text, position, file, read = readDoc) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const m = model(text);
  if (!m) return null;
  const offset = offsetAt(text, m.starts, position);
  const link = m.links.find((l) => offset >= l.start && offset <= l.end);
  if (!link || link.anchor === '') return null;
  const range = m.range(link.start, link.end);
  const show = (value) => ({ contents: { kind: 'markdown', value }, range });
  if (link.file === null) return show(described(m.doc, link.anchor, link.wiki, ''));
  const rel = link.wiki ? link.file : target(link.href);
  if (!file || !/\.json$/i.test(rel)) return null;
  const there = read(path.resolve(path.dirname(file), rel));
  const doc = there === undefined ? null : parseText(there)?.doc;
  if (!doc || !isRenderable(doc)) return show(`No such doc: ${code(rel)}`);
  return show(described(doc, link.anchor, link.wiki, ` in ${code(rel)}`));
}
