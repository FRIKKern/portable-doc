// SPDX-License-Identifier: Apache-2.0
// `images --unused`: the image files under a folder that no doc under it references, largest first. Nothing is deleted.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { UsageError, readWords } from './shared.js';
import { shown } from './words.js';

export const IMAGE_ENDINGS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'];
// The work limit: docs read, and files walked, in one run.
export const MAX_DOCS = 10_000;
export const MAX_FILES = 50_000;

/**
 * The docs (.json files, less portable-doc.json) and image files under each of `folders`, each list sorted,
 * walked as jsonFiles walks: dot folders, node_modules, symlinked folders and the config's exclude globs
 * left out. More than MAX_FILES files walked, or MAX_DOCS docs, is a usage error.
 */
export function walkFolders(folders, config = readConfig()) {
  const excluded = excluder(config);
  const docs = [];
  const images = [];
  let walked = 0;
  const walk = (dir, top) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new UsageError(`cannot read the folder ${shown(dir)}: ${readWords(error)}`);
    }
    for (const e of entries) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at, top);
        continue;
      }
      walked += 1;
      if (walked > MAX_FILES) throw new UsageError(`more than ${MAX_FILES} files under ${shown(top)}: give a smaller folder`);
      if (!e.isFile() && !(e.isSymbolicLink() && !isFolder(at))) continue;
      const lower = e.name.toLowerCase();
      const list = e.name.endsWith('.json') ? (e.name === CONFIG_FILE ? null : docs) : IMAGE_ENDINGS.some((end) => lower.endsWith(end)) ? images : null;
      if (list && !excluded(at)) list.push(at);
    }
  };
  for (const folder of folders) walk(folder, folder);
  if (docs.length > MAX_DOCS) throw new UsageError(`${docs.length} docs, more than ${MAX_DOCS} at once: give a smaller folder`);
  return { docs: [...new Set(docs)].sort(), images: [...new Set(images)].sort() };
}

/**
 * The files of `images` that no path in `used` (each resolved, as path.resolve gives it) names:
 * [{ file, bytes }], largest first, then by name. A file whose size cannot be read is left out.
 */
export function unusedImages(images, used) {
  const rows = [];
  for (const file of images) {
    if (used.has(path.resolve(file))) continue;
    try {
      rows.push({ file: shown(file), bytes: fs.statSync(file).size });
    } catch {
      /* gone or unreadable since the walk: nothing to remove */
    }
  }
  return rows.sort((a, b) => b.bytes - a.bytes || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** A size in plain words: bytes below 1 KiB, else KiB or MiB to one decimal. */
export function sizeWords(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** The text --unused prints: one line per file, size then path, and a total with how to remove them. */
export function unusedText(rows, { docs, images }) {
  const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (!rows.length) return `no unused images: ${n(images, 'image file')} and ${n(docs, 'doc')} read\n`;
  const width = rows.reduce((w, r) => Math.max(w, sizeWords(r.bytes).length), 0);
  const total = rows.reduce((sum, r) => sum + r.bytes, 0);
  return `${rows.map((r) => `${sizeWords(r.bytes).padStart(width)}  ${r.file}\n`).join('')}${n(rows.length, 'image file')} no doc references, ${sizeWords(total)} in all; nothing was deleted (remove them with git rm)\n`;
}
