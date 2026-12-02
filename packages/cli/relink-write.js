// SPDX-License-Identifier: Apache-2.0
// The writer `relink --write` and `links --fix` share: new addresses put in a doc and the doc written back.

import fs from 'node:fs';
import { lossyAt } from './json.js';
import { jsonText, readUtf8, writeWords } from './shared.js';
import { shown } from './words.js';

/**
 * Puts each place's new address (`to`) in `doc` through its writers (`sets`, as addresses gives them) and
 * writes the doc to `file`, laid out as format lays it out. null when written; else { message, text } (text
 * ready for a terminal) when it was not: a file whose keys or numbers JSON.parse would not keep as written is
 * left as it is, as format leaves it, as is one `keep` (called with the changed doc) gives a reason for.
 */
export function relinkFile(file, doc, places, keep = () => null) {
  const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
  if (lossy) {
    const message = `left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`;
    return { message, text: shown(message) };
  }
  for (const a of places) for (const set of a.sets) set(a.to);
  const why = keep(doc);
  if (why) return { message: why, text: shown(why) };
  try {
    fs.writeFileSync(file, jsonText(doc));
    return null;
  } catch (error) {
    const message = `cannot write: ${writeWords(error)}`;
    return { message, text: message };
  }
}
