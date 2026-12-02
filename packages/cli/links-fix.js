// SPDX-License-Identifier: Apache-2.0
// `links --check --fix` and `check --fix`: each dead relative link, #name or [[target]] that has one clear near
// address is rewritten in place, with the writers relink uses, so a renamed page or heading needs no hand edit.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { blocksOf, clearNear, deadLinks, folderPages } from './commands/links.js';
import { lossyAt } from './json.js';
import { jsonText, readUtf8, writeWords } from './shared.js';
import { shown } from './words.js';
import { clearWikilink, wikiPages, wikilinks } from './wikilinks.js';

/**
 * The fixes for one doc at `file`: [{ path, from, to, write }], write(href) putting an address in each place the
 * link is held. A dead relative address or #name gets its one clear near address (clearNear), a missing [[target]]
 * its one clear near page or heading (clearWikilink); the rest are left.
 */
export function linkFixes(file, doc, { cache = new Map(), root, pages = [], nearby = () => [] } = {}) {
  const fixes = [];
  const { dead, names } = deadLinks(file, doc, cache, root);
  for (const a of dead) {
    const to = clearNear(file, a.href, names, cache);
    if (to !== undefined) fixes.push({ path: a.path, from: a.href, to, write: (href) => a.sets.forEach((set) => set(href)) });
  }
  for (const w of wikilinks(blocksOf(doc), true)) {
    const to = clearWikilink(file, w.target, pages, nearby);
    if (to !== undefined) fixes.push({ path: w.path, from: w.href, to: `[[${to}]]`, write: (href) => w.set(href.slice(2, -2)) });
  }
  return fixes;
}

/**
 * Fixes the dead links of `docs` ([{ file, name, doc }], as read) and names each with `say`:
 * `<name>: relinked <from> -> <to> at <path>` (`would relink` with dryRun). Each doc is changed in memory, so a
 * check after it lists what is left; only .json files are written, and none with dryRun. A doc whose rewrite
 * would no longer validate, or would change a repeated key or inexact number, is left as it was and named on
 * stderr. Returns { fixed: [{ file, path, from, to }], failed }, failed when a file could not be written.
 */
export function fixLinks(docs, io, say, { root, dryRun = false } = {}) {
  const [cache, folders, fixed] = [new Map(), new Map(), []];
  const pages = wikiPages(docs.map(({ file, doc }) => ({ file, doc })));
  let failed = false;
  for (const { file, name, doc } of docs) {
    if (file === '-' || !/\.json$/i.test(file)) continue; // a note is read as import reads it, so it is not written back
    const fixes = linkFixes(file, doc, { cache, root, pages, nearby: () => folderPages(file, folders) });
    if (!fixes.length) continue;
    const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
    if (lossy) {
      io.stderr(`${name}: ${shown(`links not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      continue;
    }
    const valid = validate(doc).ok;
    for (const f of fixes) f.write(f.to);
    const undo = () => fixes.forEach((f) => f.write(f.from));
    if (valid && !validate(doc).ok) {
      undo();
      io.stderr(`${name}: links not fixed, left as it is, as the fixed doc would not validate\n`);
      continue;
    }
    if (!dryRun) {
      try {
        fs.writeFileSync(file, jsonText(doc));
      } catch (error) {
        undo();
        io.stderr(`${name}: cannot write: ${writeWords(error)}\n`);
        failed = true;
        continue;
      }
    }
    for (const f of fixes) {
      fixed.push({ file: name, path: f.path, from: f.from, to: f.to });
      say(`${name}: ${dryRun ? 'would relink' : 'relinked'} ${shown(f.from)} -> ${shown(f.to)} at ${shown(f.path)}\n`);
    }
  }
  return { fixed, failed };
}
