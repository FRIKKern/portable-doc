// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --fix`: before the checks run, each doc is rewritten in place the way
// `upgrade --write` (old field names to current) and `lint --fix` (heading jumps, empty
// paragraphs, the team's terms) rewrite it, then `links --check --fix` mends each dead link with one
// clear match, so what check lists after is what needs a person.

import fs from 'node:fs';
import { upgraded } from './commands/upgrade.js';
import { lossyAt } from './json.js';
import { printFixDiffs } from './fix-diff.js';
import { fixDoc } from './lint-fix.js';
import { fixLinks, fixedLine } from './links-fix.js';
import { isRenderable, jsonText, parseDoc, read, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * One file's fixes, upgrade then lint, made on the doc as parsed: { input, doc, changed, fixes, total, before },
 * `before` a copy of the doc as read when `keep`. null when there is nothing to fix, or the file is not a doc
 * (left for the checks), or a rewrite would change a repeated key or inexact number (named on stderr).
 */
async function fixOne(file, io, skip, terms, headingCase, keep = false) {
  const input = await read(file, io);
  const parsed = input.failure ? input : parseDoc(input.name, input.text);
  if (parsed.failure || !isRenderable(parsed.doc)) return null;
  // upgraded's doc may share parts with the one read, and fixDoc rewrites in place.
  const before = keep ? structuredClone(parsed.doc) : undefined;
  const { doc, changed } = upgraded(parsed.doc);
  const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, skip, terms, headingCase);
  const total = changed.length + fixes.length;
  if (!total) return null;
  const lossy = lossyAt(input.text);
  if (lossy) {
    io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
    return null;
  }
  return { input, doc, changed, fixes, total, before };
}

/**
 * check --fix --dry-run: what fixFiles would change, written nowhere. Each doc it would rewrite is printed as
 * diff prints it (`mode` 'text' or 'json', as printFixDiffs takes it), then, unless `links` is false, each dead
 * link it would mend as a `would fix` line (on stderr under 'json'). Exit 1 when anything would change, else 0.
 */
export async function dryFixes(files, io, mode, skip = new Set(), terms = undefined, links = true, headingCase = undefined) {
  const pairs = [];
  for (const file of files) {
    const step = await fixOne(file, io, skip, terms, headingCase, true);
    if (step) pairs.push({ name: step.input.name, before: step.before, after: step.doc });
  }
  const changed = await printFixDiffs(pairs, mode, io, false);
  const mended = links ? (await fixLinks(files, io, { dryRun: true })).fixed : [];
  for (const f of mended) (mode === 'json' ? io.stderr : io.stdout)(fixedLine(f, true));
  return changed || mended.length ? 1 : 0;
}

/**
 * Fixes each of `files` in place and names each one it changed with `say`
 * (`file: fixed 3 (upgrade 1, lint 2)`). A file that cannot be read, is not JSON or is not a
 * doc is left for the checks to report. A file whose repeated key or inexact number a rewrite
 * would change is left as it is and named on stderr. Returns true when a fixed file could not
 * be written. `skip` holds lint rules not to fix (--ignore); `terms` the team's words, `headingCase`
 * its heading case. Then, unless
 * `links` is false (check --skip links), each dead link with one clear match is rewritten as
 * links --check --fix does, one line each.
 */
export async function fixFiles(files, io, say, skip = new Set(), terms = undefined, links = true, headingCase = undefined) {
  let failed = false;
  for (const file of files) {
    const step = await fixOne(file, io, skip, terms, headingCase);
    if (!step) continue;
    const { input, doc, changed, fixes, total } = step;
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
      failed = true;
      continue;
    }
    say(`${input.name}: fixed ${total} (upgrade ${changed.length}, lint ${fixes.length})\n`);
  }
  if (!links) return failed;
  const mended = await fixLinks(files, io);
  for (const f of mended.fixed) say(fixedLine(f));
  return failed || mended.failed;
}
