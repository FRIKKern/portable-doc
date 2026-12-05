// SPDX-License-Identifier: Apache-2.0
// Hover on a link in `portable-doc lsp`: a #anchor, ./other.json#anchor or [[page#heading]] value shows the
// heading it names (its text and level) and the first 30 words of its section, as toExcerpt with section
// cuts them; a block id shows that block's type and first words; an anchor nothing has shows "no such
// heading" and the closest anchor there. Another doc is read only for a relative .json path that is open
// or on disk and at most MAX_DOC_BYTES, and at most one other doc per request.
// A [[page]] or [[page#heading]] wikilink is resolved as links --check resolves it (wikilinks.js), by file name, then
// title, among the .json docs in its folder: the doc's path, title and first words, "ambiguous" with the candidates,
// or "no such note" with the closest names. The folder's names are read once per change (forgetWikiPages), at most
// MAX_WIKI_DOCS docs, each at most MAX_DOC_BYTES.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { toExcerpt } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { eachBlock } from './block-walk.js';
import { listInside, readInside, under } from './inside-folder.js';
import { model } from './lsp-navigate.js';
import { offsetAt, parseText } from './lsp-text.js';
import { markdownCode, markdownText as md } from './markdown-text.js';
import { distance, isRenderable } from './shared.js';
import { wikiMatches, wikiPages } from './wikilinks.js';

const WORDS = 30;
export const MAX_WIKI_DOCS = 5000;
const folders = new Map();

/** Drop the folders' wikilink pages, so the next hover reads them again (each change). */
export function forgetWikiPages() {
  folders.clear();
}
// A doc on disk, read only inside `root` by real path (no ../ out, no symlink out). readInside refuses one over
// MAX_DOC_BYTES itself, so size is 0 here; a test's io gives a real size.
const DISK = { size: () => 0, read: (file, root) => readInside(root, file, { encoding: 'utf8', max: MAX_DOC_BYTES }) };

/**
 * What a link from `file` to `there` may read on disk: the workspace folder of `roots` that `there` lies in (another
 * root of a multi-root workspace too), else the one `file` lies in, else `file`'s own folder.
 */
const rootOf = (file, there, roots) => roots.find((r) => under(r, there)) ?? roots.find((r) => under(r, path.resolve(file))) ?? path.dirname(path.resolve(file));

/** The text of the doc a link's relative path names from `file`: the open one, else from disk inside `root` when small enough; else undefined. */
function otherText(link, file, open, io, roots) {
  if (!file || !/\.json$/i.test(link.file) || /^[a-z][a-z0-9+.-]*:|^\//i.test(link.file)) return undefined;
  try {
    const there = path.resolve(path.dirname(file), decodeURI(link.file));
    const opened = open(pathToFileURL(there).href);
    if (opened !== undefined) return opened;
    const root = rootOf(file, there, roots);
    return io.size(there, root) > MAX_DOC_BYTES ? undefined : io.read(there, root);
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

/** A doc's text: the open one, else from disk, inside `root` (its own folder by default), when at most MAX_DOC_BYTES; else undefined. */
export function textOf(file, open, io = DISK, root = path.dirname(path.resolve(file))) {
  try {
    return open(pathToFileURL(file).href) ?? (io.size(file, root) > MAX_DOC_BYTES ? undefined : io.read(file, root));
  } catch {
    return undefined;
  }
}

/** The wikiPages of the docs in `dir` (not portable-doc.json), at most MAX_WIKI_DOCS, kept until forgetWikiPages(). */
export function folderPages(dir, open, io = DISK) {
  if (!folders.has(dir)) {
    let names = [];
    try {
      names = listInside(dir, dir).filter((e) => e.isFile() && /\.json$/i.test(e.name) && e.name !== 'portable-doc.json').map((e) => e.name).sort();
    } catch {
      // an unreadable folder has no pages
    }
    const docs = [];
    for (const name of names.slice(0, MAX_WIKI_DOCS)) {
      const file = path.join(dir, name);
      const doc = parseText(textOf(file, open, io) ?? '')?.doc;
      if (isRenderable(doc)) docs.push({ file, doc });
    }
    folders.set(dir, wikiPages(docs));
  }
  return folders.get(dir);
}

/** The hover for an anchor in `there` (a link's #anchor, or a wikilink's #heading, `wiki` slugging it too). */
function anchorHover(there, anchor, wiki, where, say) {
  const hit = anchor === '' ? undefined : (there.named(anchor) ?? (wiki ? there.named(slug(anchor)) : undefined));
  const heads = outline(there.blocks);
  if (hit === undefined) {
    const names = [...new Set([...there.ids.map((i) => i.id), ...anchors(heads)])];
    let [near, best] = [undefined, Infinity];
    for (const n of names) {
      const d = distance(anchor, n);
      if (d < best) [near, best] = [n, d];
    }
    return say(`no such heading: ${markdownCode(`#${anchor}`)}${where}${near === undefined ? '; it has no headings or block ids' : `; the closest is ${markdownCode(`#${near}`)}`}`);
  }
  const head = heads.find((h) => h.path === hit);
  let block;
  eachBlock(there.blocks, (b, p) => {
    if (p === hit) block = b;
  });
  const words = head ? (/^\/blocks\/\d+$/.test(hit) ? excerpt(there.blocks, hit) : '') : excerpt([block]);
  const title = head ? `**${md(head.text)}** (heading, level ${head.level})${where}` : `the ${markdownCode(typeof block?.type === 'string' ? block.type : 'untyped')} block ${markdownCode(`#${anchor}`)}${where}`;
  return say(words ? `${title}\n\n${md(words)}` : title);
}

/** The hover for a [[page]] or [[page#heading]] target in the doc at `file`, resolved among the docs in its folder. */
function wikiHover(target, file, open, io, say) {
  const cut = target.indexOf('#');
  const page = (cut < 0 ? target : target.slice(0, cut)).trim();
  const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
  const dir = path.dirname(file);
  const pages = folderPages(dir, open, io);
  const found = wikiMatches(page, pages);
  const rel = (p) => md(path.relative(dir, p.file).split(path.sep).join('/'));
  if (found.length === 0) {
    const seen = new Map();
    for (const n of pages.flatMap((p) => p.names)) if (!seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n);
    const near = [...seen.values()]
      .map((n) => [distance(page.toLowerCase(), n.toLowerCase()), n])
      .filter(([d]) => d <= 2)
      .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
      .slice(0, 3)
      .map(([, n]) => markdownCode(`[[${n}]]`));
    return say(`no such note: ${markdownCode(`[[${page}]]`)}${near.length === 0 ? '; no note in this folder has a name close to it' : `; the closest ${near.length === 1 ? 'is' : 'are'} ${near.join(', ')}`}`);
  }
  if (found.length > 1) return say(`ambiguous: ${markdownCode(`[[${page}]]`)} names ${found.length} notes: ${found.map((p) => `${rel(p)} (${md(p.names[0])})`).join(', ')}`);
  const there = model(textOf(found[0].file, open, io) ?? '');
  if (!there) return null;
  if (heading !== '') return anchorHover(there, heading, true, ` in ${rel(found[0])}`, say);
  const title = typeof there.doc.title === 'string' && there.doc.title.trim() !== '' ? there.doc.title.trim() : found[0].names.at(-1);
  const words = excerpt(there.blocks);
  return say(`**${md(title)}** in ${rel(found[0])}${words ? `\n\n${md(words)}` : ''}`);
}

/**
 * The hover for a link value at `position` in `text` (the doc at `file`, null when unsaved), else null.
 * `open(uri)` gives an open doc's text; `io` { size, read } reads another from disk, only inside the workspace folder
 * of `roots` the doc is in (its own folder outside one).
 */
export function linkHover(text, position, file, open = () => undefined, io = DISK, roots = []) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const m = model(text);
  if (!m) return null;
  const offset = offsetAt(text, m.starts, position);
  const inside = (l) => offset >= l.start && offset <= l.end;
  const wiki = file ? m.wikis.find((w) => inside(w) && !w.target.trim().startsWith('#')) : undefined;
  const link = wiki ?? m.links.find(inside);
  if (!link) return null;
  const range = m.range(link.start, link.end);
  const say = (value) => ({ contents: { kind: 'markdown', value }, range });
  if (wiki) return wikiHover(wiki.target, file, open, io, say);
  const there = link.file === null ? m : model(otherText(link, file, open, io, roots) ?? '');
  if (!there) return null;
  return anchorHover(there, link.anchor, link.wiki, link.file === null ? '' : ` in ${md(link.file)}`, say);
}
