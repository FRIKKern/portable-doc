// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <folder> -o <folder> --check`: name each doc that is missing or not what import would write.

import fs from 'node:fs';
import { firstDiff } from './format-diff.js';
import { jsonText, read } from './shared.js';
import { shown } from './words.js';

/** One row per note: { ok, file, output, state } with state 'same', 'missing' or 'differs' (and the first differing
 * line as diff), or { ok: false, file, output?, error } when the note or its doc cannot be read. Writes nothing.
 * `convert(text, ids, note)` gives the { doc } import would write for that note. */
export async function checkFolder(notes, target, convert, ids, io) {
  const rows = [];
  for (const note of notes) {
    const input = await read(note, io);
    const output = shown(target(note));
    if (input.failure) {
      rows.push({ ok: false, file: input.name, error: input.failure });
      continue;
    }
    const made = convert(input.text, ids, note);
    // A note that is not read (refused-files.js) has no doc to miss.
    if (made.unread) {
      rows.push({ ok: false, file: input.name, error: made.failure });
      continue;
    }
    const want = jsonText(made.doc);
    if (!fs.existsSync(target(note))) {
      rows.push({ ok: true, file: input.name, output, state: 'missing' });
      continue;
    }
    const have = await read(target(note), io);
    if (have.failure) rows.push({ ok: false, file: input.name, output, error: have.failure });
    else if (have.text === want) rows.push({ ok: true, file: input.name, output, state: 'same' });
    else rows.push({ ok: true, file: input.name, output, state: 'differs', diff: firstDiff(have.text, want) });
  }
  return rows;
}

/** Print the rows (text: each missing or differing doc by its note, then the first differing line); the exit code. */
export function reportCheck(rows, json, io) {
  const ok = rows.every((r) => r.ok && r.state === 'same');
  if (json) io.stdout(jsonText({ ok, files: rows }));
  for (const r of json ? [] : rows) {
    if (!r.ok) io.stderr(`${r.output ?? r.file}: ${r.error.message}\n`);
    else if (r.state === 'missing') io.stdout(`${r.file}: ${r.output} missing\n`);
    else if (r.state === 'differs') io.stdout(`${r.file}: ${r.output} differs\n  line ${r.diff.line}: has ${r.diff.have}, want ${r.diff.want}\n`);
  }
  return rows.some((r) => !r.ok) ? 2 : ok ? 0 : 1;
}
