// SPDX-License-Identifier: Apache-2.0
// check --cache: each doc's problems per check kept in a plain JSON file, under a hash of the doc's bytes and
// one of all else that sets them (portable-doc.json, the lint flags, the CLI version), so a rerun checks only
// the docs that changed. A doc's links are kept only while every checked doc's path and anchors stay the same
// and each relative link it has points at one of those docs. Safe to delete; one it cannot use is ignored.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { anchorsOf } from './doc-anchors.js';
import { eachBlock } from './block-walk.js';
import { links } from './link-list.js';
import { limitsOf, srcOf } from './lint-table-image.js';
import { captionSrcs } from './lint-video-captions.js';
import { isRelative, resolved } from './commands/links.js';
import { writeWords } from './shared.js';
import { shown } from './words.js';

export const CACHE_FILE = '.portable-doc-cache.json';
const FORMAT = 1;
const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** The cache file: --cache-file's, else .portable-doc-cache.json beside portable-doc.json, else in the current folder. */
export const cachePath = (opts, config) => opts.cacheFile ?? (config ? path.join(config.dir, CACHE_FILE) : CACHE_FILE);

/** A hash of all but a doc's bytes that sets its problems: portable-doc.json as written (with --config-profile's name), the lint options and the CLI version. */
export function settingsOf(config, options) {
  // The nearest file's bytes, and those of each file layered under it.
  const own = config?.file ? [config.file, ...(config.layers ?? [])].map((f) => fs.readFileSync(f, 'utf8')).join('\n') : null;
  const text = config?.profile === undefined ? own : JSON.stringify([own, config.profile]);
  return hash(JSON.stringify([VERSION, text, [...options.ignore].sort(), options.maxWords, options.maxSentenceWords, options.terms ?? null, options.headingCase ?? null, options.dictionaryKey ?? null, options.tags ?? null, options.domains ?? null, options.allowHosts ?? null, limitsOf(options), options.citeKeys ? [...options.citeKeys].sort() : null, options.dateFormat ?? null]));
}

/** The cache in `file` as { links, docs }; none yet, or one with other settings, is empty, and one it cannot use says so in one line. */
export function readCache(file, settings, io) {
  const empty = { links: null, docs: {} };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return empty;
    data = null;
  }
  if (!isMap(data) || data.format !== FORMAT || data.version !== VERSION || !isMap(data.docs)) {
    const why = isMap(data) && data.format === FORMAT && typeof data.version === 'string' ? `was written by portable-doc ${shown(data.version)}` : 'is not a cache check can read';
    io.stderr(`${shown(file)}: ${why}; checking every doc\n`);
    return empty;
  }
  return data.settings === settings ? { links: typeof data.links === 'string' ? data.links : null, docs: data.docs } : empty;
}

/**
 * The cache for one check run over `docs` ({ file, name, doc, text }): `problems(d, check, run)` gives the problems
 * stored for doc `d` when its bytes and the settings are unchanged (links: and the docs' anchors too), else calls
 * `run()` and keeps them; `write()` saves the file and gives an error line, or '' when written.
 */
export function openCache(file, settings, docs, withLinks, io) {
  const old = readCache(file, settings, io);
  const key = withLinks ? hash(JSON.stringify(docs.map((d) => [path.resolve(d.file), [...anchorsOf(d.doc)].sort()]))) : old.links;
  const files = new Set(docs.map((d) => path.resolve(d.file)));
  const inside = (d) => links(blocksOf(d.doc)).every((l) => !isRelative(l.href) || files.has(resolved(d.file, l.href)));
  // image-heavy weighs a doc's local image files and video-captions reads its local captions files, which its bytes do not show: such a doc is linted again.
  const weighs = (d) => {
    let local = false;
    eachBlock(blocksOf(d.doc), (b) => void (local ||= isRelative(srcOf(b) ?? '') || captionSrcs(b).some(isRelative)));
    return local;
  };
  const made = new Map();
  const hashes = new WeakMap();
  // A doc read again with other bytes (lsp keeps one cache open) gets an entry of its own.
  const entryOf = (d) => {
    if (!hashes.has(d)) hashes.set(d, hash(d.text));
    const h = hashes.get(d);
    if (made.get(d.name)?.hash !== h) {
      const e = old.docs[d.name];
      made.set(d.name, { hash: h, problems: isMap(e) && e.hash === h && isMap(e.problems) ? { ...e.problems } : {} });
    }
    return made.get(d.name);
  };
  return {
    problems(d, check, run) {
      const entry = entryOf(d);
      const stale = (check === 'links' && (old.links !== key || !inside(d))) || (check === 'lint' && weighs(d));
      if (stale || !Array.isArray(entry.problems[check])) entry.problems[check] = run();
      return entry.problems[check];
    },
    write() {
      const data = { format: FORMAT, version: VERSION, settings, links: key, docs: { ...old.docs, ...Object.fromEntries(made) } };
      try {
        fs.writeFileSync(file, `${JSON.stringify(data)}\n`);
        return '';
      } catch (error) {
        return `${shown(file)}: ${writeWords(error)}`;
      }
    },
  };
}
