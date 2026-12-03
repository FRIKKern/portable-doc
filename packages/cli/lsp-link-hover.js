// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor, ./other.json#anchor or [[page#heading]] value shows the
// heading it names (its text and level) and the first 30 words of its section, as toExcerpt with section
// cuts them; a block id shows that block's type and first words; an anchor nothing has shows "no such
// heading" and the closest anchor there. Another doc is read only for a relative .json path that is open
// or on disk and at most MAX_DOC_BYTES, and at most one other doc per request.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { toExcerpt } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { eachBlock } from './block-walk.js';
import { model } from './lsp-navigate.js';
import { offsetAt } from './lsp-text.js';
import { distance } from './shared.js';

const WORDS = 30;
const DISK = { size: (file) => fs.statSync(file).size, read: (file) => fs.readFileSync(file, 'utf8') };
export const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');

/** The text of the doc a link's relative path names from `file`: the open one, else from disk when small enough; else undefined. */
function otherText(link, file, open, io) {
  if (!file || !/\.json$/i.test(link.file) || /^[a-z][a-z0-9+.-]*:|^\//i.test(link.file)) return undefined;
  try {
    const there = path.resolve(path.dirname(file), decodeURI(link.file));
    const opened = open(pathToFileURL(there).href);
    if (opened !== undefined) return opened;
    return io.size(there) > MAX_DOC_BYTES ? undefined : io.read(there);
  } catch {
    return undefined;
  }
}

/** The first words of `blocks` (all, or the section a top-level heading's path starts), '' when it has none. */
function excerpt(blocks, section) {
  try {
    return toExcerpt(blocks, section === undefined ? { words: WORDS } : { words: WORDS, section });
  } catch {
    return '';
  }
}

/**
 * The hover for a link value at `position` in `text` (the doc at `file`, null when unsaved), else null.
 * `open(uri)` gives an open doc's text; `io` { size, read } reads another from disk.
 */
export function linkHover(text, position, file, open = () => undefined, io = DISK) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const m = model(text);
  if (!m) return null;
  const offset = offsetAt(text, m.starts, position);
  const link = m.links.find((l) => offset >= l.start && offset <= l.end);
  if (!link) return null;
  const there = link.file === null ? m : model(otherText(link, file, open, io) ?? '');
  if (!there) return null;
  const where = link.file === null ? '' : ` in ${md(link.file)}`;
  const range = m.range(link.start, link.end);
  const say = (value) => ({ contents: { kind: 'markdown', value }, range });
  const hit = link.anchor === '' ? undefined : (there.named(link.anchor) ?? (link.wiki ? there.named(slug(link.anchor)) : undefined));
  const heads = outline(there.blocks);
  if (hit === undefined) {
    const names = [...new Set([...there.ids.map((i) => i.id), ...anchors(heads)])];
    let [near, best] = [undefined, Infinity];
    for (const n of names) {
      const d = distance(link.anchor, n);
      if (d < best) [near, best] = [n, d];
    }
    return say(`no such heading: \`#${link.anchor}\`${where}${near === undefined ? '; it has no headings or block ids' : `; the closest is \`#${near}\``}`);
  }
  const head = heads.find((h) => h.path === hit);
  let block;
  eachBlock(there.blocks, (b, p) => {
    if (p === hit) block = b;
  });
  const words = head ? (/^\/blocks\/\d+$/.test(hit) ? excerpt(there.blocks, hit) : '') : excerpt([block]);
  const title = head ? `**${md(head.text)}** (heading, level ${head.level})${where}` : `the \`${block?.type ?? 'untyped'}\` block \`#${link.anchor}\`${where}`;
  return say(words ? `${title}\n\n${md(words)}` : title);
}
