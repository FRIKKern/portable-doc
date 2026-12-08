// SPDX-License-Identifier: Apache-2.0
// check --cache: each doc's problems per check kept in a plain JSON file, under a hash of the doc's bytes and
// one of all else that sets them (portable-doc.json, the lint flags, the CLI version), so a rerun checks only
// the docs that changed. A doc's links are kept only while every checked doc's path and anchors stay the same
// and each relative link it has points at one of those docs. Safe to delete; one it cannot use is ignored.
// lint's section rules (SECTION_RULES) are kept per section too, under a hash of the section's blocks and the doc's
// other keys, so an edit to one section of a long doc lints that section again and runs only the other rules on all.

import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { anchorsOf } from './doc-anchors.js';
import { MAX_ASSET_BYTES, readInside, realPath, writeInside } from './inside-folder.js';
import { eachBlock, isHeading } from './block-walk.js';
import { SECTION_RULES } from './lint-core.js';
import { links } from './link-list.js';
import { limitsOf, srcOf } from './lint-table-image.js';
import { captionSrcs } from './lint-video-captions.js';
import { isRelative, resolved } from './commands/links.js';
import { writeWords } from './shared.js';
import { shown } from './words.js';

export const CACHE_FILE = '.portable-doc-cache.json';
const FORMAT = 2;
const VERSION = createRequire(import.meta.url)('./package.json').version;

// The cache file is read and written only as itself in its folder, by real path: a .portable-doc-cache.json that is a
// symlink (a repo can hold one) is never read through nor written through, so check --cache cannot overwrite what it
// points at.
const folderOf = (file) => path.dirname(path.resolve(file));

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** How many sections lint ran on: a count for tests. */
export const sectionRuns = { count: 0 };

/** A doc's top-level blocks cut before each top-level heading, as { from, blocks }. */
function sectionsOf(blocks) {
  const out = [];
  blocks.forEach((b, i) => {
    if (!out.length || (isMap(b) && typeof b.type === 'string' && isHeading(b))) out.push({ from: i, blocks: [] });
    out.at(-1).blocks.push(b);
  });
  return out;
}

// A problem's path moved by `by` top-level blocks: /blocks/3/content/0 by 10 is /blocks/13/content/0.
const moved = (p, by) => ({ ...p, path: p.path.replace(/^\/blocks\/([0-9]+)/, (_, n) => `/blocks/${Number(n) + by}`) });

/** The cache file: --cache-file's, else .portable-doc-cache.json beside portable-doc.json, else in the current folder. */
export const cachePath = (opts, config) => opts.cacheFile ?? (config ? path.join(config.dir, CACHE_FILE) : CACHE_FILE);

/** A hash of all but a doc's bytes that sets its problems: portable-doc.json as written (with --config-profile's name), the lint options and the CLI version. */
export function settingsOf(config, options) {
  // The nearest file's bytes, and those of each file layered under it.
  const own = config?.file ? [config.file, ...(config.layers ?? [])].map((f) => (real => readInside(path.dirname(real), real, { encoding: 'utf8' }))(realPath(f) ?? path.resolve(f))).join('\n') : null;
  const text = config?.profile === undefined ? own : JSON.stringify([own, config.profile]);
  return hash(JSON.stringify([VERSION, text, [...options.ignore].sort(), options.maxWords, options.maxSentenceWords, options.terms ?? null, options.headingCase ?? null, options.dictionaryKey ?? null, options.tags ?? null, options.domains ?? null, options.allowHosts ?? null, limitsOf(options), options.citeKeys ? [...options.citeKeys].sort() : null, options.dateFormat ?? null]));
}

/** The cache in `file` as { links, docs }; none yet, or one with other settings, is empty, and one it cannot use says so in one line. */
export function readCache(file, settings, io) {
  const empty = { links: null, docs: {} };
  let data;
  try {
    data = JSON.parse(readInside(folderOf(file), path.resolve(file), { encoding: 'utf8', max: MAX_ASSET_BYTES }));
  } catch (error) {
    if (error.code === 'ENOENT') return empty;
    data = null;
  }
  if (isMap(data) && Number.isInteger(data.format) && data.format > 0 && data.format < FORMAT) {
    io.stderr(`${shown(file)}: was written in an older cache format; checking every doc\n`);
    return empty;
  }
  if (!isMap(data) || data.format !== FORMAT || data.version !== VERSION || !isMap(data.docs)) {
    const why = isMap(data) && data.format === FORMAT && typeof data.version === 'string' ? `was written by portable-doc ${shown(data.version)}` : 'is not a cache check can read';
    io.stderr(`${shown(file)}: ${why}; checking every doc\n`);
    return empty;
  }
  return data.settings === settings ? { links: typeof data.links === 'string' ? data.links : null, docs: data.docs } : empty;
}

/**
 * The cache for one check run over `docs` ({ file, name, doc, text }): `problems(d, check, run, part)` gives the problems
 * stored for doc `d` when its bytes and the settings are unchanged (links: and the docs' anchors too), else calls
 * `run()` and keeps them; `write()` saves the file and gives an error line, or '' when written. With `part` (lint over
 * some of the doc's blocks), lint's section rules come from each section's stored problems, `part` run on the sections
 * that have none, and `run(given)` runs the other rules on the whole doc.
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
  // Each section rule's problems over doc `d`, from its sections' stored ones (any the doc had, as a section may move) or `part`'s run; the doc's entry keeps only its own sections.
  const sectionProblems = (d, entry, part) => {
    const kept = { ...old.docs[d.name]?.sections, ...entry.sections };
    const rest = isMap(d.doc) ? JSON.stringify({ ...d.doc, blocks: null }) : '';
    const given = new Map([...SECTION_RULES].map((r) => [r, []]));
    entry.sections = {};
    for (const s of sectionsOf(blocksOf(d.doc))) {
      const k = hash(JSON.stringify([rest, s.blocks]));
      let found = kept[k];
      if (!Array.isArray(found)) {
        sectionRuns.count += 1;
        found = part(s.blocks).filter((p) => SECTION_RULES.has(p.rule));
      }
      entry.sections[k] = found;
      for (const p of found) given.get(p.rule).push(moved(p, s.from));
    }
    return given;
  };
  const hashes = new WeakMap();
  // A doc read again with other bytes (lsp keeps one cache open) gets an entry of its own.
  const entryOf = (d) => {
    if (!hashes.has(d)) hashes.set(d, hash(d.text));
    const h = hashes.get(d);
    if (made.get(d.name)?.hash !== h) {
      const e = old.docs[d.name];
      const same = isMap(e) && e.hash === h;
      made.set(d.name, { hash: h, problems: same && isMap(e.problems) ? { ...e.problems } : {}, ...(same && isMap(e.sections) ? { sections: e.sections } : {}) });
    }
    return made.get(d.name);
  };
  return {
    problems(d, check, run, part) {
      const entry = entryOf(d);
      const stale = (check === 'links' && (old.links !== key || !inside(d))) || (check === 'lint' && weighs(d));
      if (stale || !Array.isArray(entry.problems[check])) {
        // Section hashes stringify the doc's fields. Lint over the whole doc if they nest past the validator's limit.
        entry.problems[check] = part && walkDepth(d.doc) <= MAX_VALUE_DEPTH ? run(sectionProblems(d, entry, part)) : run();
      }
      return entry.problems[check];
    },
    write() {
      const data = { format: FORMAT, version: VERSION, settings, links: key, docs: { ...old.docs, ...Object.fromEntries(made) } };
      try {
        writeInside(folderOf(file), path.resolve(file), `${JSON.stringify(data)}\n`);
        return '';
      } catch (error) {
        return `${shown(file)}: ${writeWords(error)}`;
      }
    },
  };
}
