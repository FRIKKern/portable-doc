// SPDX-License-Identifier: Apache-2.0
// import and convert --dry-run: the command runs as ever into a temporary folder, then each file it wrote there
// is listed against the real output, new, changed or unchanged, and nothing is written there.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { jsonText } from './shared.js';
import { shown } from './words.js';

/** The real path of `file`, written under `tmp` for the output `output` (tmp/<its name>, or a file beside it). */
export function placeOf(file, tmp, output) {
  const rel = path.relative(tmp, file);
  const [first, ...rest] = rel.split(path.sep);
  if (first === path.basename(path.resolve(output))) return rest.length ? path.join(output, rest.join(path.sep)) : output;
  return path.join(path.dirname(output), rel);
}

/** 'new', 'changed' or 'unchanged': the bytes at `from` against the file at `dest`. */
function stateOf(from, dest) {
  if (!fs.existsSync(dest)) return 'new';
  return !isFolder(dest) && fs.readFileSync(dest).equals(fs.readFileSync(from)) ? 'unchanged' : 'changed';
}

/** Each file under `tmp` (links skipped) as { output, state }: its real path for `output` and how it stands there. */
export function wouldWrite(tmp, output) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (!entry.isSymbolicLink()) found.push({ output: shown(placeOf(file, tmp, output)), state: stateOf(file, placeOf(file, tmp, output)) });
    }
  };
  walk(tmp);
  return found.sort((a, b) => (a.output < b.output ? -1 : a.output > b.output ? 1 : 0));
}

/** `notices` (a list) as { code: count }, id_added (an id given, not anything lost) left out. */
export function noticeCounts(notices = []) {
  const counts = {};
  for (const n of notices) if (n.code !== 'id_added') counts[n.code] = (counts[n.code] ?? 0) + 1;
  return counts;
}

/**
 * The rows ({ input, format, output, state, notices, attachments } or { input, format, error }) given each
 * of `files` not one of theirs: one beside a row's doc named for it (a-images/, a-cell-1.png) is that row's
 * attachment, any other is listed after them.
 */
export function withAttachments(rows, files) {
  const others = [];
  for (const file of files) {
    const row = rows.find((r) => r.output === file.output);
    if (row) {
      row.state = file.state;
      continue;
    }
    const owner = rows.find((r) => r.output && file.output.startsWith(path.join(path.dirname(r.output), `${path.basename(r.output, path.extname(r.output))}-`)));
    if (owner) owner.attachments.push(file);
    else others.push(file);
  }
  return others;
}

// The format read, and for convert the one written.
const formats = (row) => (row.to ? `${row.format} -> ${row.to}` : row.format);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Prints the plan: --json { files, others, total }, else one line a row, its attachments under it, and a total line. */
export function printPlan(rows, others, json, io) {
  const written = [...rows.filter((r) => r.output && r.state), ...rows.flatMap((r) => r.attachments ?? []), ...others];
  const by = (state) => written.filter((f) => f.state === state).length;
  const notices = rows.reduce((a, r) => a + Object.values(r.notices ?? {}).reduce((x, y) => x + y, 0), 0);
  const total = { inputs: rows.length, files: written.length, new: by('new'), changed: by('changed'), unchanged: by('unchanged'), notices, failed: rows.filter((r) => r.error).length };
  if (json) return io.stdout(jsonText({ files: rows, others, total }));
  const lines = [];
  for (const row of rows) {
    if (row.error) {
      lines.push(`${row.input} (${formats(row)}): failed: ${row.error}\n`);
      continue;
    }
    const counts = Object.entries(row.notices);
    const said = counts.length ? `${plural(counts.reduce((a, [, n]) => a + n, 0), 'notice')} (${counts.map(([code, n]) => `${code} x${n}`).join(', ')})` : 'no notices';
    lines.push(`${row.input} (${formats(row)}) -> ${row.output}: ${row.state ?? 'not written'}, ${said}\n`);
    for (const file of row.attachments) lines.push(`  + ${file.output}: ${file.state}\n`);
  }
  for (const file of others) lines.push(`+ ${file.output}: ${file.state}\n`);
  lines.push(`total: ${plural(total.inputs, 'input')}, ${plural(total.files, 'file')} to write (${total.new} new, ${total.changed} changed, ${total.unchanged} unchanged), ${plural(notices, 'notice')}${total.failed ? `, ${total.failed} failed` : ''}; nothing written\n`);
  io.stdout(lines.join(''));
}
