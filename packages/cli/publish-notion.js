// SPDX-License-Identifier: Apache-2.0
// publish --to notion: a folder of docs as the Markdown tree Notion's import takes, as a folder or a zip:
// <Title>.md pages in the notion flavour, a subfolder as the page of its index doc with its docs in a folder
// of the same name, each page's images in a folder named for it, links between docs as relative .md paths.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { images } from './commands/images.js';
import { MAX_ASSET_BYTES, readInside } from './inside-folder.js';
import { addresses, isRelative, target } from './link-list.js';
import { titleOf } from './outline-folder.js';
import { readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { zip } from './zip.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const parentOf = (id) => id.split('/').slice(0, -1).join('/');
const join = (dir, name) => (dir === '' ? name : `${dir}/${name}`);
const enc = (s) => encodeURIComponent(s).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const fileAt = (at) => {
  try {
    const real = fs.realpathSync(at);
    return fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
};

/**
 * A title as a file name every platform takes: no / \ : * ? " < > | or control character, runs of spaces
 * one, no leading dot, no trailing dot or space, at most 100 characters, and a name Windows keeps for a
 * device (CON, NUL, COM1, ...) given a trailing _.
 */
export const pageName = (title) => {
  const name = Array.from(
    String(title)
      .replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[.\s]+/, ''),
  )
    .slice(0, 100)
    .join('')
    .replace(/[.\s]+$/, '');
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `${name}_` : name;
};

/**
 * Each doc's page by id, docs [{ id, title }] in order: { file: <dir>/<Name>.md, assets: <dir>/<Name> }, and
 * `claim(dir, base, ext)`, a name free in `dir` (case ignored). A name is its title's (else its file's), ' 2',
 * ' 3' when its folder has it already; a subfolder takes the name of its index doc's page (else its own),
 * and its docs go in the folder of that name, beside that page, as Notion nests a page's subpages.
 */
export function notionPages(docs) {
  const top = treeFolder(); // the tree's top folder
  const taken = new Map([['', top]]); // a folder of the tree, as claim was given it -> its names
  // A folder of the tree by its path: each part looked up once, so a deep path costs its length, not its square.
  const folderAt = (dir) => {
    let at = taken.get(dir);
    if (at) return at;
    at = top;
    for (const part of dir.split('/')) if ((at = at?.sub.get(part)) === undefined) break;
    at ??= treeFolder();
    taken.set(dir, at);
    return at;
  };
  const claim = (dir, base, ext = '') => claimIn(folderAt(dir), base, ext);
  const pages = new Map();
  // The folders of docs as a tree of their ids' parts, each { at, path, kids, index }: its folder in the tree and
  // that folder's path once named, its subfolders by part, and its index doc. A doc's folder is its id less its
  // last /part, so '' (the top) is both no parts and the one part '' (as in '/x'); x/ and /x are two folders.
  const root = { at: top, path: '', kids: new Map(), index: undefined };
  root.kids.set('', { at: top, path: '', kids: new Map(), index: undefined });
  const kid = (node, part) => node.kids.get(part) ?? node.kids.set(part, { at: undefined, path: '', kids: new Map(), index: undefined }).get(part);
  const split = docs.map((d) => {
    const parts = d.id.split('/');
    const last = parts.pop();
    return { d, parts, last };
  });
  for (const { d, parts, last } of split) {
    if (parts.length > 0 && /^index$/i.test(last)) parts.reduce(kid, root).index = d; // the last one wins
  }
  // A doc's folder of the tree, each folder above it named first, top down, as the first doc in it is met.
  const folderOf = (parts) => {
    let node = root;
    for (const part of parts) {
      const up = node;
      node = kid(up, part);
      if (node.at !== undefined) continue;
      const own = node.index;
      const name = claimIn(up.at, pageName(own?.title ?? '') || pageName(part) || 'Untitled');
      node.path = join(up.path, name);
      node.at = treeFolder();
      up.at.sub.set(name, node.at);
      if (own) pages.set(own.id, { file: `${node.path}.md`, assets: node.path });
    }
    return node;
  };
  for (const { d, parts, last } of split) {
    const node = folderOf(parts);
    if (pages.has(d.id)) continue; // a subfolder's index doc: named with its folder
    const name = claimIn(node.at, pageName(d.title) || pageName(last) || 'Untitled');
    pages.set(d.id, { file: `${join(node.path, name)}.md`, assets: join(node.path, name) });
  }
  return { pages, claim };
}

// A folder of the tree: the lowercased names in it, its subfolders by name, and for each base and extension
// numbered on a clash (base 2, base 3, ...) the next number to try, every number below it taken already.
const treeFolder = () => ({ names: new Set(), sub: new Map(), next: new Map() });

// A name free in `folder` (case ignored): base+ext, else base n+ext for the least n from 2 not taken, searched
// from where the last search for that base and ext stopped, so k clashes cost k tries, not k squared.
// Lowercasing a letter looks at its neighbours only up to a space or a digit (a final Σ), so every base and ext
// with the same lowercased `base ` and `0ext` give the same lowercased names and share one count.
function claimIn(folder, base, ext = '') {
  const own = `${base}${ext}`;
  if (!folder.names.has(own.toLowerCase())) return folder.names.add(own.toLowerCase()), own;
  const head = `${base} `.toLowerCase();
  const tail = `0${ext}`.toLowerCase();
  const runs = folder.next.get(head) ?? folder.next.set(head, new Map()).get(head);
  let n = runs.get(tail) ?? 2;
  while (folder.names.has(`${base} ${n}${ext}`.toLowerCase())) n++;
  runs.set(tail, n + 1);
  folder.names.add(`${base} ${n}${ext}`.toLowerCase());
  return `${base} ${n}${ext}`;
}

// A path in the tree as an address from a page in `dir`: led by ./ or ../, each part encoded.
const hrefFrom = (dir, to) => {
  const rel = path.posix.relative(dir, to);
  return (rel.startsWith('../') ? rel : `./${rel}`)
    .split('/')
    .map((s) => (s === '.' || s === '..' ? s : enc(s)))
    .join('/');
};

/**
 * One doc's files: its page and each local image it shows, [[tree path, { data } or { from }]]. The page opens
 * with its title as a # heading (Notion's page title) unless the doc already does; a link to a doc of the
 * folder points at that doc's page (its #anchor left off: Notion's import links pages, not headings).
 */
export function notionFiles(site, d, byFile, io) {
  const copy = structuredClone(d.doc);
  const blocks = blocksOf(copy);
  const page = site.tree.pages.get(d.id);
  const dir = parentOf(page.file);
  const files = [];
  const copied = new Map(); // an image file -> its path in the tree
  for (const img of images(blocks)) {
    if (img.type === 'field-image' || !isRelative(img.src)) continue;
    const real = fileAt(path.resolve(path.dirname(d.file), target(img.src)));
    const rel = real === null || site.realFolder === null ? '' : path.relative(site.realFolder, real);
    if (!inside(rel)) {
      io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is not a file in the folder; not copied\n`);
      continue;
    }
    if (!copied.has(real)) {
      const ext = path.extname(real).replace(/[^\w.]/g, '');
      const at = join(page.assets, site.tree.claim(page.assets, pageName(path.basename(real, path.extname(real))) || 'image', ext));
      copied.set(real, at);
      files.push([at, { from: real }]);
    }
    img.block.src = hrefFrom(dir, copied.get(real));
  }
  for (const a of addresses(blocks)) {
    if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
    const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
    if (!to) {
      io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
      continue;
    }
    const href = hrefFrom(dir, site.tree.pages.get(to.id).file);
    for (const set of a.sets) set(href);
  }
  const title = titleOf(d.doc, d.file);
  const first = blocks[0];
  const titled = first?.type === 'heading' && first.level === 1 && toPlainText({ blocks: [first] }).trim() === title.trim();
  const head = { type: 'heading', level: 1, content: [{ type: 'text', value: title }] };
  const doc = { ...(Array.isArray(copy) ? {} : copy), blocks: titled ? blocks : [head, ...blocks] };
  files.push([page.file, { data: toMarkdown(doc, { flavor: 'notion' }) }]);
  return files;
}

/** The tree as one zip at -o: its entries sorted by path, each at one fixed time, so the same docs give the same bytes. Returns an exit code. */
export function writeNotionZip(site, planned, io) {
  const { out, output, opts } = site;
  const entries = [];
  for (const [name, entry] of [...planned].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    try {
      entries.push({ name, data: entry.from === undefined ? Buffer.from(entry.data) : readInside(site.folder, entry.from, { max: MAX_ASSET_BYTES }) });
    } catch (error) {
      return io.stderr(`${shown(entry.from)}: cannot read: ${readWords(error)}\n`), 2;
    }
  }
  if (opts.dryRun) return io.stdout(entries.map((e) => `would write ${shown(`${output}:${e.name}`)}\n`).join('')), 0;
  let had = null;
  try {
    had = fs.readFileSync(out);
  } catch {
    /* not there yet */
  }
  // A file there that is not a zip is not one publish wrote.
  if (had !== null && had.length > 0 && !(had.length >= 4 && had.readUInt32LE(0) === 0x04034b50) && !opts.force) {
    return io.stderr(`${shown(output)}: not a zip publish wrote; not overwritten (--force overwrites it)\nportable-doc publish: nothing written\n`), 1;
  }
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, zip(entries));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}
