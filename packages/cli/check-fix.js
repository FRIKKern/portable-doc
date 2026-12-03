// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --fix`: before the checks run, each doc is rewritten in place the way
// `upgrade --write` (old field names to current) and `lint --fix` (heading jumps, empty
// paragraphs, the team's terms) rewrite it, then `links --check --fix` mends each dead link with one
// clear match, so what check lists after is what needs a person.

import fs from 'node:fs';
import { upgraded } from './commands/upgrade.js';
import { lossyAt } from './json.js';
import { fixDiff, fixDoc } from './lint-fix.js';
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
 */
export async function fixFiles(files, io, say, skip = new Set(), terms = undefined, links = true, headingCase = undefined) {
  let failed = false;
  for (const file of files) {
    const { input, doc, changed, fixes, total } = await fixed(file, io, skip, terms, headingCase);
    if (!total) continue;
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

/** One file upgraded and lint-fixed in memory: { input, before, doc, changed, fixes, total }; total 0 when there is nothing to write; before (with keep) the doc unfixed. */
async function fixed(file, io, skip, terms, headingCase, keep = false) {
  const input = await read(file, io);
  const parsed = input.failure ? input : parseDoc(input.name, input.text);
  if (parsed.failure || !isRenderable(parsed.doc)) return { input: parsed, total: 0 };
  // The doc as read, kept only for a diff, as the fixes below change it in place.
  const before = keep ? structuredClone(parsed.doc) : undefined;
  const { doc, changed } = upgraded(parsed.doc);
  const { fixes } = fixDoc(Array.isArray(doc) ? doc : doc.blocks, skip, terms, headingCase);
  const total = changed.length + fixes.length;
  const lossy = total && lossyAt(input.text);
  if (lossy) {
    io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
    return { input: parsed, total: 0 };
  }
  return { input: parsed, before, doc, changed, fixes, total };
}

/**
 * check --fix --dry-run: what fixFiles would change in each of `files`, written nowhere and printed as
 * diff prints it (`form` text), or as diff --json's objects, one per changed file, in a list (`form` json);
 * the links it would mend follow as `would fix` lines (on stderr under json). A file that cannot be read
 * or is not a doc is named on stderr. Exit 2 for one of those, 1 when anything would change, else 0.
 */
export async function dryRunFiles(files, io, form, skip = new Set(), terms = undefined, links = true, headingCase = undefined) {
  let failed = false;
  const diffs = [];
  for (const file of files) {
    const { input, before, doc, total } = await fixed(file, io, skip, terms, headingCase, true);
    if (input.failure || !isRenderable(input.doc)) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure ? input.failure.message : 'not a doc: a blocks array or { "blocks": [...] }'}\n`);
    } else if (total) diffs.push(await fixDiff(before, doc, [input.name, `${input.name} (fixed)`]));
  }
  if (form === 'json') io.stdout(jsonText(diffs.map((d) => d.json)));
  else io.stdout(diffs.flatMap((d) => d.lines.map((l) => `${l}\n`)).join(''));
  const mended = links ? await fixLinks(files, io, { dryRun: true }) : { fixed: [], failed: false };
  for (const f of mended.fixed) (form === 'json' ? io.stderr : io.stdout)(fixedLine(f, true));
  return failed || mended.failed ? 2 : diffs.length || mended.fixed.length ? 1 : 0;
}
