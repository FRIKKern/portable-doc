// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --fix`: before the checks run, each doc is rewritten in place the way
// `upgrade --write` (old field names to current) and `lint --fix` (heading jumps, empty
// paragraphs, the team's terms) rewrite it, then `links --check --fix` mends each dead link with one
// clear match, so what check lists after is what needs a person.

import fs from 'node:fs';
import { upgraded } from './commands/upgrade.js';
import { fixDiff, fixDiffText } from './fix-diff.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { fixLinks, fixedLine } from './links-fix.js';
import { isRenderable, jsonText, parseDoc, read, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * Fixes each of `files` in place and names each one it changed with `say`
 * (`file: fixed 3 (upgrade 1, lint 2)`). A file that cannot be read, is not JSON or is not a
 * doc is left for the checks to report. A file whose repeated key or inexact number a rewrite
 * would change is left as it is and named on stderr. Returns { failed, changed }: `failed` when a
 * fixed file could not be written, `changed` when a file changed (with `dryRun`, would). `skip` holds
 * lint rules not to fix (--ignore); `terms` the team's words, `headingCase` its heading case. With
 * `dryRun` nothing is written: each file's fixes are said as diff prints them. Then, unless
 * `links` is false (check --skip links), each dead link with one clear match is rewritten as
 * links --check --fix does (with `dryRun`, would be), one line each.
 */
export async function fixFiles(files, io, say, skip = new Set(), terms = undefined, links = true, headingCase = undefined, dryRun = false) {
  let [failed, any] = [false, false];
  for (const file of files) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure || !isRenderable(parsed.doc)) continue;
    // Upgrade keeps unchanged blocks as they are, so lint --fix would change the doc read too.
    const before = dryRun ? structuredClone(parsed.doc) : null;
    const { doc, changed } = upgraded(parsed.doc);
    const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, skip, terms, headingCase);
    const total = changed.length + fixes.length;
    if (!total) continue;
    const lossy = lossyAt(input.text);
    if (lossy) {
      io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      continue;
    }
    if (dryRun) {
      say(await fixDiffText([fixDiff(input.name, before, doc)]));
      any = true;
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
      failed = true;
      continue;
    }
    any = true;
    say(`${input.name}: fixed ${total} (upgrade ${changed.length}, lint ${fixes.length})\n`);
  }
  if (!links) return { failed, changed: any };
  const mended = await fixLinks(files, io, { dryRun });
  for (const f of mended.fixed) say(fixedLine(f, dryRun));
  return { failed: failed || mended.failed, changed: any || mended.fixed.length > 0 };
}
