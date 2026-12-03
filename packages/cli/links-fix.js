// SPDX-License-Identifier: Apache-2.0
// `links --check --fix` (and `check --fix`): each missing relative .json address, #name or [[target]] with one
// clear match is rewritten in place, as relink writes it; the rest are left for a person.

import fs from 'node:fs';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { folderPages, found, missingLinks, target } from './commands/links.js';
import { lossyAt } from './json.js';
import { addresses } from './link-list.js';
import { distance, isRenderable, jsonText, load, readUtf8, writeWords } from './shared.js';
import { shown } from './words.js';
import { missingWikilinks, wikiPages } from './wikilinks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const inner = (wiki) => wiki.slice(2, -2);
const BATCH = 50;

/** The one name in `names` nearest to `word` within 2 edits, case ignored; undefined when none, or when two differ and tie. */
export function unique(word, names) {
  let best = [];
  let bestDistance = 3;
  for (const name of names) {
    const d = distance(word.toLowerCase(), name.toLowerCase());
    if (d < bestDistance) [best, bestDistance] = [[name], d];
    else if (d === bestDistance && !best.some((b) => b.toLowerCase() === name.toLowerCase())) best.push(name);
  }
  return best.length === 1 ? best[0] : undefined;
}

/** Whether a fix `to` for a dead link of `file` is there: a #name, or a .json file (with its #name) that is. */
export const hrefThere = (file, to, cache, root) => to.startsWith('#') || (/\.json$/i.test(target(to)) && found(file, to, cache, root));

// Each wikilink whose target `moves` holds gets the new target.
function retarget(v, moves, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return;
  if (Array.isArray(v)) return void v.forEach((x) => retarget(x, moves, depth + 1));
  if (!isMap(v)) return;
  if (v.type === 'wikilink' && typeof v.target === 'string' && moves.has(v.target)) v.target = moves.get(v.target);
  for (const x of Object.values(v)) retarget(x, moves, depth + 1);
}

/**
 * Fix the dead links of `inputs` (files, folders already walked): { fixed: [{ file, path, from, to }],
 * left: [{ file, href, path, near }], errors: [{ file, message }], failed }. A fix is one clear match that is
 * there; a file move keeps the #name, and only a .json target is moved to. Only a .json doc is written, and not
 * when it holds a repeated key or inexact number, or would no longer validate: its fixes are then left.
 * `failed` is true when a file could not be written. With `dryRun` no file is written. `write(file, doc)` writes a
 * fixed doc (by default as format lays it out, to its file); `pause()`, when given, is awaited every BATCH files.
 */
export async function fixLinks(inputs, io, { root, dryRun = false, write = (file, doc) => fs.writeFileSync(file, jsonText(doc)), pause } = {}) {
  const [cache, folders, loaded, fixed, left, errors] = [new Map(), new Map(), [], [], [], []];
  let failed = false;
  const step = async (i) => pause && i && i % BATCH === 0 && (await pause());
  for (const [i, file] of inputs.entries()) {
    await step(i);
    loaded.push({ file, input: await load(file, io, { markdown: true }) });
  }
  const pages = wikiPages(loaded.filter((l) => !l.input.failure).map((l) => ({ file: l.file, doc: l.input.doc })));
  for (const [i, { file, input }] of loaded.entries()) {
    await step(i);
    if (input.failure) {
      errors.push({ file: input.name, message: input.failure.message });
      continue;
    }
    const { doc, name } = input;
    const nearby = () => folderPages(file, folders);
    const own = [missingLinks(file, doc, cache, root), missingLinks(file, doc, cache, root, unique)].map((r) => r.missing);
    const wiki = [missingWikilinks(file, doc, pages, nearby), missingWikilinks(file, doc, pages, nearby, unique)].map((r) => r.missing);
    const writable = /\.json$/i.test(file) && isRenderable(doc);
    // A wikilink fix must be there too: its kept #heading may not be in the doc it now names.
    const wikiThere = (to) => !missingWikilinks(file, [{ type: 'paragraph', content: [{ type: 'wikilink', target: inner(to), children: [] }] }], pages, nearby).missing.length;
    const [hrefs, targets, mine] = [new Map(), new Map(), []];
    for (const [list, sure, there, moves, key] of [[own[0], own[1], (to) => hrefThere(file, to, cache, root), hrefs, (h) => h], [wiki[0], wiki[1], wikiThere, targets, inner]]) {
      list.forEach((l, i) => {
        const to = sure[i].near;
        const row = { file: name, href: l.href, path: l.path, near: l.near ?? null };
        if (writable && to !== undefined && there(to)) {
          moves.set(key(l.href), key(to));
          mine.push({ row, fix: { file: name, path: l.path, from: l.href, to } });
        } else left.push(row);
      });
    }
    if (!mine.length) continue;
    const leave = (why) => {
      io.stderr(`${name}: ${shown(`links not fixed, left as they are, as ${why}`)}\n`);
      for (const m of mine) left.push(m.row);
    };
    if (!dryRun) {
      const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
      if (lossy) {
        leave(`a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`);
        continue;
      }
      const valid = validate(doc).ok;
      for (const a of addresses(blocksOf(doc))) if (hrefs.has(a.href)) for (const set of a.sets) set(hrefs.get(a.href));
      retarget(blocksOf(doc), targets);
      if (valid && !validate(doc).ok) {
        leave('the doc would no longer validate');
        continue;
      }
      try {
        write(file, doc);
      } catch (error) {
        io.stderr(`${name}: cannot write: ${writeWords(error)}\n`);
        for (const m of mine) left.push(m.row);
        failed = true;
        continue;
      }
    }
    for (const m of mine) fixed.push(m.fix);
  }
  return { fixed, left, errors, failed };
}

/** A fixed (or, with dryRun, fixable) link as one line: '<file>: fixed <from> -> <to> at <block path>'. */
export const fixedLine = (f, dryRun = false) => `${f.file}: ${dryRun ? 'would fix' : 'fixed'} ${shown(f.from)} -> ${shown(f.to)} at ${shown(f.path)}\n`;

/** `links --check --fix [--dry-run] [--json]`: exit 2 on an unreadable or unwritable file, 1 when a link is left missing, else 0. */
export async function fixRun(inputs, io, { json, root, dryRun }) {
  const { fixed, left, errors, failed } = await fixLinks(inputs, io, { root, dryRun });
  if (!json) for (const e of errors) io.stderr(`${e.file}: ${e.message}\n`);
  if (json) io.stdout(jsonText({ fixed, left, ...(errors.length ? { errors } : {}) }));
  else {
    for (const f of fixed) io.stdout(fixedLine(f, dryRun));
    for (const l of left) io.stdout(`${l.file}: missing ${shown(l.href)} at ${shown(l.path)}${l.near === null ? '' : `; did you mean ${shown(l.near)}?`}\n`);
    io.stdout(`${fixed.length} ${dryRun ? 'to fix, no file written' : 'fixed'}, ${left.length} left missing\n`);
  }
  return errors.length || failed ? 2 : left.length || (dryRun && fixed.length) ? 1 : 0;
}
