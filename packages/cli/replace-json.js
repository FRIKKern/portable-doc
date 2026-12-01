// SPDX-License-Identifier: Apache-2.0
// What `portable-doc replace` prints: its text lines, or with --json one JSON list in the shape relink --json prints.

import { jsonText } from './shared.js';
import { shown } from './words.js';

/** The printer replace hands its places, rewrites and failures to; `end` prints the last lines, or the JSON list once. */
export function replaceOutput(io, json) {
  const rows = [];
  const errors = [];
  return {
    /** The changes a run without --write would make in one file: { file, path, before, after } each. */
    places(list) {
      if (json) for (const r of list) rows.push(r);
      else io.stdout(list.map((r) => `${r.file}: ${shown(r.path)}: ${shown(r.before)} -> ${shown(r.after)}\n`).join(''));
    },
    replaced(file, count) {
      if (json) rows.push({ file, replaced: count });
      else io.stdout(`${file}: replaced ${count}\n`);
    },
    /** A file that could not be read, was left as it is, or could not be written; `text` is its stderr wording. */
    fail(file, message, text = message) {
      if (json) errors.push({ file, message });
      else io.stderr(`${file}: ${text}\n`);
    },
    end(found, split, from) {
      if (json) {
        if (split) rows.push({ split });
        if (errors.length) rows.push({ errors });
        io.stdout(jsonText(rows));
        return;
      }
      if (!found && !errors.length) io.stdout(`no text holds ${shown(from)}\n`);
      if (split) io.stdout(`${split} more split across marks (such as bold and plain), not changed\n`);
    },
  };
}
