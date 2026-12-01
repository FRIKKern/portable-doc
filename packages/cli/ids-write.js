// SPDX-License-Identifier: Apache-2.0
// `portable-doc ids --write`: give every block in each file or folder doc an id in place (with --dedupe, rename repeated ids).

import fs from 'node:fs';
import { isFolder, jsonFiles } from './check.js';
import { lossyAt } from './json.js';
import { UsageError, isRenderable, jsonText, parseDoc, read, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * Rewrite each file whose doc `fix` changes, in place, through jsonText as format and upgrade write.
 * `fix(doc)` changes the doc and returns its list of changes; `line(name, change)` is the stderr line for one;
 * stdout names each file written with its count and `done` ('docs/guide.json: 7 ids added').
 * A file with no change is left untouched. 0 done, 2 when a file could not be read, parsed or written.
 */
export async function writeIds(files, io, { fix, line, done }) {
  if (!files.length || files.includes('-')) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  let code = 0;
  const fail = (name, message) => void (io.stderr(`${name}: ${message}\n`), (code = 2));
  for (const file of inputs) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure) {
      fail(input.name, parsed.failure.message);
      continue;
    }
    if (!isRenderable(parsed.doc)) {
      fail(input.name, 'not a doc: a blocks array or { "blocks": [...] }');
      continue;
    }
    const changes = fix(parsed.doc);
    if (!changes.length) continue;
    // An in-place rewrite must not lose a repeated key or round a number the file holds.
    const lossy = lossyAt(input.text);
    if (lossy) {
      fail(input.name, shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`));
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(parsed.doc));
    } catch (error) {
      fail(input.name, `cannot write: ${writeWords(error)}`);
      continue;
    }
    io.stderr(changes.map((c) => line(input.name, c)).join(''));
    io.stdout(`${input.name}: ${changes.length} ${changes.length === 1 ? 'id' : 'ids'} ${done}\n`);
  }
  return code;
}
