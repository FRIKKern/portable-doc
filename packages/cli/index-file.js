// SPDX-License-Identifier: Apache-2.0
// The search index file `portable-doc index` writes, built from docs already read. The index command reads
// them from a folder and the MCP index tool is sent them; both build the file here, so both write the same.

import { createIndex } from './search-index.js';
import { INDEX_FORMAT, INDEX_VERSION } from './search-reader.js';

export const MAX_DOCS = 10_000;
export const MAX_INDEX_BYTES = 20 * 1024 * 1024;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * `index` (createIndex, every doc added) as the index file's value: docs ([{ file, url? }]) by `urls` (file to address),
 * sections, words and `stamps` (each doc's [file, size, mtime, sha256], in order), which search --index holds the docs to.
 */
export function indexFile(index, urls = new Map(), stamps = []) {
  const docs = [];
  const at = new Map();
  const sections = [];
  const words = new Map();
  for (const { file, section, tf, length } of index.entries()) {
    if (!at.has(file)) at.set(file, docs.push(urls.has(file) ? { file, url: urls.get(file) } : { file }) - 1);
    const s = sections.push([at.get(file), section.heading, section.anchor, section.path, length, section.blocks.flatMap((b) => [b.path, b.text])]) - 1;
    for (const [word, n] of tf) {
      if (!words.has(word)) words.set(word, []);
      words.get(word).push(s, n);
    }
  }
  return { format: INDEX_FORMAT, version: INDEX_VERSION, docs, sections, words: Object.fromEntries(words), stamps };
}

/** The page address of the doc at `rel` (its /-separated path under the folder) under `root` (a URL), .json, .md or .markdown replaced by `ext`. */
export function pageUrl(rel, root, ext) {
  const page = rel.replace(/\.(json|md|markdown)$/i, ext === '/' ? '/' : ext);
  return new URL(page.split('/').map(encodeURIComponent).join('/'), root).href;
}

/**
 * The index file, built from docs added in the order the folder walk gives them: add(file, rel, doc, stamp)
 * for each (`root` null for no addresses, `stamp` null for none), then done() gives { value, text, bytes },
 * `text` the file's text and `bytes` its size.
 */
export function indexBuilder({ root = null, ext = '.html' } = {}) {
  const index = createIndex();
  const urls = new Map();
  const stamps = [];
  return {
    add(file, rel, doc, stamp = null) {
      index.add(file, Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
      if (stamp) stamps.push(stamp);
      if (root !== null) urls.set(file, pageUrl(rel, root, ext));
    },
    done() {
      const value = indexFile(index, urls, stamps);
      const text = `${JSON.stringify(value)}\n`;
      return { value, text, bytes: Buffer.byteLength(text) };
    },
  };
}

/** Why an index file of `bytes` is too big for a page to load, or null. */
export const tooBig = (bytes) => (bytes > MAX_INDEX_BYTES ? `the index is ${(bytes / 1024 / 1024).toFixed(1)} MB, over the 20 MB a page should load` : null);
