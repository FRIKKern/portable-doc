// SPDX-License-Identifier: Apache-2.0
// `images --unused`: the image files under a folder that no doc under it references, largest first.
// Each doc's images and links are read as images and links read them, each local address resolved from
// the doc's folder (a /path from --root). Nothing is deleted. Work limit: MAX_DOCS docs, MAX_FILES files.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { variantOf } from './image-variants.js';
import { links } from './link-list.js';
import { UsageError, isRenderable, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';
import { isRelative, resolved } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

export const IMAGE_ENDINGS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'];
export const MAX_DOCS = 10_000;
export const MAX_FILES = 50_000;

const isImage = (name) => IMAGE_ENDINGS.includes(path.extname(name).toLowerCase());

/** The docs and image files under `folder`: dot folders, node_modules and portable-doc.json's excludes left out. */
export function walkFolder(folder, config = readConfig()) {
  const excluded = excluder(config);
  const [docs, pictures] = [[], []];
  let walked = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new UsageError(`cannot read the folder ${shown(dir)}: ${readWords(error)}`);
    }
    for (const e of entries) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
        continue;
      }
      if (!e.isFile()) continue;
      if (++walked > MAX_FILES) throw new UsageError(`${shown(folder)} holds over ${MAX_FILES} files: give a smaller folder`);
      if (e.name.endsWith('.json') && e.name !== CONFIG_FILE && !excluded(at)) docs.push(at);
      else if (isImage(e.name) && !excluded(at)) pictures.push(at);
    }
  };
  walk(folder);
  if (docs.length > MAX_DOCS) throw new UsageError(`${shown(folder)} holds over ${MAX_DOCS} docs: give a smaller folder`);
  return { docs: docs.sort(), pictures: pictures.sort() };
}

/**
 * The image files under `folder` no doc under it references: { rows: [{ file, bytes }] largest first, docs,
 * failures: [{ name, message }] }. A doc that cannot be read, is over MAX_DOC_BYTES or is not a doc is a failure,
 * and the images only it references may then be listed. `srcsOf(blocks)` gives a doc's image srcs (images()).
 */
export function unusedImages(folder, srcsOf, { root, config } = {}) {
  const { docs, pictures } = walkFolder(folder, config);
  const used = new Set();
  const failures = [];
  for (const file of docs) {
    let text;
    try {
      if (fs.statSync(file).size > MAX_DOC_BYTES) throw Object.assign(new Error('over 32 MiB, not read'), { plain: true });
      text = readUtf8(file).replace(/^﻿/, '');
    } catch (error) {
      failures.push({ name: shown(file), message: error.plain ? error.message : readWords(error) });
      continue;
    }
    const parsed = parseDoc(shown(file), text);
    if (parsed.failure || !isRenderable(parsed.doc)) {
      failures.push({ name: shown(file), message: parsed.failure?.message ?? 'not a doc: a blocks array or { "blocks": [...] }' });
      continue;
    }
    const blocks = Array.isArray(parsed.doc) ? parsed.doc : parsed.doc.blocks;
    for (const href of [...links(blocks).map((l) => l.href), ...srcsOf(blocks)]) {
      const fromRoot = root !== undefined && href.startsWith('/') && !href.startsWith('//');
      if (isRelative(href) || fromRoot) used.add(resolved(file, href, root));
    }
  }
  const rows = pictures
    // shot@2x.png and shot-800w.png are shot.png's responsive variants (image-variants.js): used when it is.
    .filter((file) => !used.has(path.resolve(file)) && !(variantOf(path.basename(file)) && used.has(path.resolve(path.dirname(file), variantOf(path.basename(file))))))
    .map((file) => ({ file, bytes: fs.statSync(file).size }))
    .sort((a, b) => b.bytes - a.bytes || (a.file < b.file ? -1 : 1));
  return { rows, docs: docs.length, failures };
}

/** `n` bytes in words: 812 B, 4.1 KiB, 2.3 MiB. */
export const sizeWords = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1024 / 1024).toFixed(1)} MiB`);
