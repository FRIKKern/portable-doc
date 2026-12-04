// SPDX-License-Identifier: Apache-2.0
// The links to one heading anchor moved to another, shared by the lsp's Update links (lsp-heading-rename.js) and
// `anchors --rename`: #old in the doc itself, ./doc.json#old and doc.json#old in others (relink's rewrite,
// commands/relink.js), each [[Doc#heading]] naming that doc by its title or file name (and [[#heading]] in it), and
// its own toc items. Each edit replaces one JSON string, so the rest of the text stays as it is.

import path from 'node:path';
import { slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { addresses } from './link-list.js';
import { moved } from './commands/relink.js';
import { isRenderable } from './shared.js';
import { textEdits } from './lsp-rename-file.js';
import { parseText } from './lsp-text.js';
import { wikilinks } from './wikilinks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The addresses a doc in `dir` links `file`#`target` by: #target in the doc itself (dir null), else its relative path, with ./ and without. */
export function linkForms(dir, file, target) {
  if (dir === null) return [`#${target}`];
  const rel = path.relative(dir, file).split(path.sep).join('/');
  return rel.startsWith('../') ? [`${rel}#${target}`] : [`./${rel}#${target}`, `${rel}#${target}`];
}

/** The names a [[wikilink]] can call `file` by, lowercased: its title and its file name without .json. */
export const pageKeys = (file, title) => new Set([typeof title === 'string' ? title.trim() : '', path.basename(file).replace(/\.json$/i, '')].filter((n) => n !== '').map((n) => n.toLowerCase()));

/**
 * `doc` (a doc in `dir`, null for `file` itself) changed in place: each link to `file`#`old` moved to #`to`, a
 * wikilink's page words kept; `keys` are pageKeys of `file`. The count moved.
 */
export function relinkHeading(doc, dir, file, old, to, keys) {
  const blocks = blocksOf(doc);
  const forms = linkForms(dir, file, old);
  const toForms = linkForms(dir, file, to);
  let n = 0;
  for (const a of addresses(blocks)) {
    const next = forms.map((f, i) => moved(a.href, f, toForms[i])).find((t) => t !== null);
    if (next === undefined) continue;
    n++;
    for (const set of a.sets) set(next);
  }
  for (const w of wikilinks(blocks)) {
    const cut = w.target.indexOf('#');
    if (cut < 0) continue;
    const page = w.target.slice(0, cut);
    const heading = w.target.slice(cut + 1).trim();
    const here = page.trim() === '' ? dir === null : keys.has(page.trim().toLowerCase());
    if (!here || (heading.toLowerCase() !== old && slug(heading) !== old)) continue;
    n++;
    w.set(`${page}#${to}`);
  }
  if (dir === null) {
    eachBlock(blocks, (b) => {
      if (b.type !== 'toc' || !Array.isArray(b.items)) return;
      for (const item of b.items) if (isMap(item) && item.anchor === old) (item.anchor = to), n++;
    });
  }
  return n;
}

/** The links in `text` (a doc in `dir`) to `file`#`old` and, with `to`, the text edits moving them to #`to`: { count, edits }; null when it is not a doc. */
export function headingLinkEdits(text, dir, file, old, to, keys) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const count = relinkHeading(parsed.doc, dir, file, old, to ?? old, keys);
  return { count, edits: to === null || !count ? [] : textEdits(text, parsed.doc) };
}
