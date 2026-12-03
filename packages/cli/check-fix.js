// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --fix`: before the checks run, each doc is rewritten in place the way
// `upgrade --write` (old field names to current) and `lint --fix` (heading jumps, empty
// paragraphs, the team's terms) rewrite it, then `links --check --fix` mends each dead link with one
// clear match, so what check lists after is what needs a person.

import fs from 'node:fs';
import { upgraded } from './commands/upgrade.js';
import { lossyAt } from './json.js';
import { fixDiff } from './lint-fix-diff.js';
import { fixDoc } from './lint-fix.js';
import { fixLinks, fixedLine } from './links-fix.js';
import { isRenderable, jsonText, parseDoc, read, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * Fixes each of `files` in place and names each one it changed with `say`
 * (`file: fixed 3 (upgrade 1, lint 2)`). A file that cannot be read, is not JSON or is not a
 * doc is left for the checks to report. A file whose repeated key or inexact number a rewrite
 * would change is left as it is and named on stderr. Returns true when a fixed file could not
 * be written. `skip` holds lint rules not to fix (--ignore); `terms` the team's words, `headingCase`
 * its heading case. Then, unless
 * `links` is false (check --skip links), each dead link with one clear match is rewritten as
 * links --check --fix does, one line each.
 * With `preview` ({ diffs: [], links: [] }, check --fix --dry-run) nothing is written or said: each doc
 * a fix would change goes in preview.diffs as fixDiff gives it, and the links links --fix would mend in preview.links.
 */
export async function fixFiles(files, io, say, skip = new Set(), terms = undefined, links = true, headingCase = undefined, preview = null) {
  let failed = false;
  for (const file of files) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure || !isRenderable(parsed.doc)) continue;
    const before = preview && structuredClone(parsed.doc);
    const { doc, changed } = upgraded(parsed.doc);
    const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, skip, terms, headingCase);
    const total = changed.length + fixes.length;
    if (!total) continue;
    const lossy = lossyAt(input.text);
    if (lossy) {
      io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      continue;
    }
    if (preview) {
      preview.diffs.push(fixDiff(before, doc, input.name));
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
  if (!links) return failed;
  const mended = await fixLinks(files, io, { dryRun: Boolean(preview) });
  if (preview) return (preview.links = mended.fixed), failed || mended.failed;
  for (const f of mended.fixed) say(fixedLine(f));
  return failed || mended.failed;
}
