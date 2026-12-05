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
const isIndex = (id) => /^index$/i.test(id.split('/').pop());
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
  const taken = new Map(); // a folder of the tree -> the lowercased names in it
  const claim = (dir, base, ext = '') => {
    const names = taken.get(dir) ?? taken.set(dir, new Set()).get(dir);
    let name = base;
    for (let n = 2; names.has(`${name}${ext}`.toLowerCase()); n++) name = `${base} ${n}`;
    names.add(`${name}${ext}`.toLowerCase());
    return `${name}${ext}`;
  };
  const pages = new Map();
  const folders = new Map([['', '']]); // a folder of docs -> its folder in the tree
  const index = new Map(docs.filter((d) => isIndex(d.id) && d.id.includes('/')).map((d) => [parentOf(d.id), d]));
  const folderOf = (from) => {
    if (folders.has(from)) return folders.get(from);
    const up = folderOf(parentOf(from));
    const own = index.get(from);
    const name = claim(up, pageName(own?.title ?? '') || pageName(from.split('/').pop()) || 'Untitled');
    folders.set(from, join(up, name));
    if (own) pages.set(own.id, { file: `${join(up, name)}.md`, assets: join(up, name) });
    return join(up, name);
  };
  for (const d of docs) {
    const dir = folderOf(parentOf(d.id));
    if (pages.has(d.id)) continue; // a subfolder's index doc: named with its folder
    const name = claim(dir, pageName(d.title) || pageName(d.id.split('/').pop()) || 'Untitled');
    pages.set(d.id, { file: `${join(dir, name)}.md`, assets: join(dir, name) });
  }
  return { pages, claim };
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
