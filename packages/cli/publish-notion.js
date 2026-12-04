// SPDX-License-Identifier: Apache-2.0
// publish --to notion: a folder of docs as the Markdown tree Notion's import takes, as a folder or a zip.
// Each doc is <Title>.md in the notion flavour; a subfolder is the page of its index doc (else its own
// name) with its docs in a folder of the same name, Notion's nesting; images sit in the page's folder.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { addresses } from './link-list.js';
import { titleOf } from './outline-folder.js';
import { readWords, writeWords } from './shared.js';
import { shown } from './words.js';
import { images } from './commands/images.js';
import { isRelative, target } from './commands/links.js';
import { zip } from './zip.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const isIndex = (id) => /^index$/i.test(id.split('/').pop());
const parentOf = (id) => id.split('/').slice(0, -1).join('/');
const join = (dir, name) => (dir === '' ? name : `${dir}/${name}`);
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const encoded = (rel) => rel.split('/').map(encodeURIComponent).join('/');
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

/** `title` as a file name every platform takes: no / \ : * ? " < > | or control characters, no dot or space at its ends, at most 200 bytes. */
export function safeName(title) {
  let name = title.normalize('NFC').replace(/[\p{Cc}/\\:*?"<>|]/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  while (Buffer.byteLength(name) > 200) name = [...name].slice(0, -1).join('').replace(/[. ]+$/, '');
  if (name === '') return 'Untitled';
  return RESERVED.test(name) ? `${name} page` : name;
}

/**
 * Each doc's page by id, from [{ id, title }] in outline order, and `claim(dir, base, ext)`, which gives a
 * name in `dir` no page, page folder or file there has, case ignored: base, else "base 2", "base 3".
 */
export function notionPages(docs) {
  const taken = new Map();
  const claim = (dir, base, ext, page = false) => {
    const names = taken.get(dir) ?? taken.set(dir, new Set()).get(dir);
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base} ${n}`;
      // A page holds its file and the folder of the same name, which keeps its subpages and images.
      const keys = (page ? [name, `${name}.md`] : [`${name}${ext}`]).map((k) => k.toLowerCase());
      if (keys.some((k) => names.has(k))) continue;
      for (const k of keys) names.add(k);
      return `${name}${ext}`;
    }
  };
  const dirs = new Map([['', '']]);
  const pages = new Map();
  const dirOf = (folder) => {
    if (dirs.has(folder)) return dirs.get(folder);
    const up = dirOf(parentOf(folder));
    const index = docs.find((d) => parentOf(d.id) === folder && isIndex(d.id));
    const stem = claim(up, safeName(index ? index.title : folder.split('/').pop()), '', true);
    if (index) pages.set(index.id, join(up, `${stem}.md`));
    dirs.set(folder, join(up, stem));
    return dirs.get(folder);
  };
  for (const d of docs) {
    const dir = dirOf(parentOf(d.id));
    if (!pages.has(d.id)) pages.set(d.id, join(dir, `${claim(dir, safeName(d.title), '', true)}.md`));
  }
  return { pages, claim };
}

/** The tree's files, page path -> { data } or image path -> { from }: links between docs as the relative .md path Notion resolves. */
export function notionFiles(docs, realFolder, io) {
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const { pages, claim } = notionPages(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
  const planned = new Map();
  for (const d of docs) {
    const page = pages.get(d.id);
    const own = page.slice(0, -'.md'.length);
    const copy = structuredClone(d.doc);
    for (const a of addresses(blocksOf(copy))) {
      if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
      const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
      if (!to) {
        io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
        continue;
      }
      const rel = encoded(path.posix.relative(path.posix.dirname(page), pages.get(to.id)));
      const hash = a.href.indexOf('#');
      for (const set of a.sets) set((rel.startsWith('../') ? rel : `./${rel}`) + (hash === -1 ? '' : a.href.slice(hash)));
    }
    const copied = new Map(); // an image file -> its name in the page's folder
    for (const img of images(blocksOf(copy))) {
      if (img.type === 'field-image' || !isRelative(img.src)) continue;
      let real = null;
      try {
        real = fs.realpathSync(path.resolve(path.dirname(d.file), target(img.src)));
      } catch {
        /* no such file */
      }
      if (real === null || realFolder === null || !inside(path.relative(realFolder, real))) {
        io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is not a file in the folder; not copied\n`);
        continue;
      }
      if (!copied.has(real)) {
        const ext = path.extname(real).replace(/[^\w.]/g, '');
        copied.set(real, claim(own, safeName(path.basename(real, path.extname(real))), ext));
        planned.set(join(own, copied.get(real)), { from: real });
      }
      img.block.src = `./${encoded(`${path.posix.basename(own)}/${copied.get(real)}`)}`;
    }
    planned.set(page, { data: toMarkdown(copy, { flavor: 'notion' }) });
  }
  return planned;
}

/** Write the planned tree to `out` as one zip, entries sorted, each at one fixed time, so the same docs give the same bytes. Returns the exit code. */
export function writeNotionZip(planned, out, output, dryRun, io) {
  if (dryRun) return io.stdout(`would write ${shown(output)}\n`), 0;
  const entries = [];
  for (const name of [...planned.keys()].sort()) {
    const entry = planned.get(name);
    try {
      entries.push({ name, data: entry.from === undefined ? entry.data : fs.readFileSync(entry.from) });
    } catch (error) {
      return io.stderr(`${shown(entry.from)}: cannot read: ${readWords(error)}\n`), 2;
    }
  }
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, zip(entries));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}
