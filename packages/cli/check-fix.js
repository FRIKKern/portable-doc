// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --fix`: before the checks run, each doc is rewritten in place the way
// `upgrade --write` (old field names to current) and `lint --fix` (heading jumps, empty
// paragraphs, the team's terms) rewrite it, so what check lists after is what needs a person.

import fs from 'node:fs';
import { upgraded } from './commands/upgrade.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { fixLinks } from './links-fix.js';
import { isRenderable, jsonText, load, parseDoc, read, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * Fixes each of `files` in place and names each one it changed with `say`
 * (`file: fixed 3 (upgrade 1, lint 2)`). A file that cannot be read, is not JSON or is not a
 * doc is left for the checks to report. A file whose repeated key or inexact number a rewrite
 * would change is left as it is and named on stderr. Returns true when a fixed file could not
 * be written. `skip` holds lint rules not to fix (--ignore); `terms` the team's words.
 */
export async function fixFiles(files, io, say, skip = new Set(), terms = undefined) {
  let failed = false;
  for (const file of files) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure || !isRenderable(parsed.doc)) continue;
    const { doc, changed } = upgraded(parsed.doc);
    const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, skip, terms);
    const total = changed.length + fixes.length;
    if (!total) continue;
    const lossy = lossyAt(input.text);
    if (lossy) {
      io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
      failed = true;
      continue;
    }
    say(`${input.name}: fixed ${total} (upgrade ${changed.length}, lint ${fixes.length})\n`);
  }
  return failed;
}

/**
 * After fixFiles: each dead relative link, #name or [[target]] of `files` with one clear near address rewritten in
 * place, as links --check --fix does, each named with `say`. Returns true when a fixed file could not be written.
 */
export async function fixLinkFiles(files, io, say) {
  const docs = [];
  for (const file of files) {
    const input = await load(file, io);
    if (!input.failure && isRenderable(input.doc)) docs.push({ file, name: input.name, doc: input.doc });
  }
  return fixLinks(docs, io, say).failed;
}
