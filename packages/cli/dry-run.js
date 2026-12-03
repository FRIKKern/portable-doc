// SPDX-License-Identifier: Apache-2.0
// --dry-run for import and convert: the command runs as it always does, through its own code, with its output
// pointed into a temporary folder; each file it wrote there is listed at the path it would have, new, changed
// or same, and the folder goes. Only the write step differs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsonText } from './shared.js';
import { shown } from './words.js';

/** A new temporary folder for a dry run; the caller removes it (done). */
export const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-'));
export const done = (tmp) => fs.rmSync(tmp, { recursive: true, force: true });

/** Every file under `root` (symlinks left out), as paths relative to it, sorted. */
function walk(root, rel = '') {
  if (!fs.existsSync(path.join(root, rel))) return [];
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(rel, entry.name);
    return entry.isDirectory() ? walk(root, name) : entry.isSymbolicLink() ? [] : [name];
  }).sort();
}

/** 'new' when nothing is at `dest`, 'same' when its bytes are `made`'s, else 'changed'. */
function stateOf(made, dest) {
  if (!fs.existsSync(dest) || fs.statSync(dest).isDirectory()) return 'new';
  return fs.readFileSync(dest).equals(fs.readFileSync(made)) ? 'same' : 'changed';
}

/** Notices counted by code; id_added (--ids) names an id given, not anything to check. */
export function countCodes(notices = []) {
  const counts = {};
  for (const n of notices) if (n.code !== 'id_added') counts[n.code] = (counts[n.code] ?? 0) + 1;
  return counts;
}
const sum = (counts = {}) => Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * The rows of a dry run that wrote under `tmp`: one per entry ({ file, format, to?, output, notices }, `output` a
 * file under `tmp`, or { file, format, to?, error }), with its output's state and the other files under `tmp` named
 * for its doc (<doc>-images/…, <doc>-cell-1.png: the longest doc stem they start with; all of them when there is
 * one entry) as its attachments. Each path is said where it would be: under `dest` in place of `tmp`. Files no
 * entry owns are `other`.
 */
export function dryRows(tmp, dest, entries) {
  const at = (rel) => ({ path: shown(path.join(dest, rel)), state: stateOf(path.join(tmp, rel), path.join(dest, rel)) });
  const outs = entries.map((e) => (e.error || e.output === undefined ? undefined : path.relative(tmp, e.output)));
  const rows = entries.map(({ file, format, to, error, notices }, i) =>
    error || outs[i] === undefined ? { file, format, ...(to ? { to } : {}), error } : { file, format, ...(to ? { to } : {}), output: at(outs[i]).path, state: at(outs[i]).state, notices: countCodes(notices), attachments: [] });
  const owned = rows.filter((row) => row.attachments);
  const other = [];
  for (const rel of walk(tmp)) {
    if (outs.includes(rel)) continue;
    let owner = owned.length === 1 ? rows.indexOf(owned[0]) : -1;
    let longest = 0;
    outs.forEach((out, i) => {
      const stem = out === undefined ? '' : `${out.replace(/\.[^./\\]*$/, '')}-`;
      if (stem.length > longest && rel.startsWith(stem)) [owner, longest] = [i, stem.length];
    });
    (owner < 0 ? other : rows[owner].attachments).push(at(rel));
  }
  return { rows, other };
}

/** The rows as --json gives them, or one line per input (its attachments under it) and a total; nothing is written. */
export function printDry({ rows, other }, json, io) {
  const writes = [...rows.flatMap((r) => (r.error ? [] : [r, ...r.attachments])), ...other];
  const count = (state) => writes.filter((w) => w.state === state).length;
  const total = { inputs: rows.length, files: writes.length, new: count('new'), changed: count('changed'), same: count('same'), notices: rows.reduce((n, r) => n + sum(r.notices), 0) };
  if (json) return io.stdout(jsonText({ ok: rows.every((r) => !r.error), dryRun: true, files: rows, other, total }));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const codes = (counts) => (sum(counts) ? `${plural(sum(counts), 'notice')} (${Object.entries(counts).map(([code, n]) => `${code} ${n}`).join(', ')})` : '0 notices');
  const kind = (r) => `(${r.format}${r.to ? ` to ${r.to}` : ''})`;
  const line = (r) => (r.error ? `${shown(r.file)} ${kind(r)}: ${r.error.message}\n` : `${shown(r.file)} ${kind(r)} -> ${r.output}: ${r.state}, ${codes(r.notices)}\n${r.attachments.map((a) => `  ${a.path}: ${a.state}\n`).join('')}`);
  io.stdout(`${rows.map(line).join('')}${other.map((a) => `other: ${a.path}: ${a.state}\n`).join('')}dry run: ${plural(total.inputs, 'input')}, ${plural(total.files, 'file')} to write (${total.new} new, ${total.changed} changed, ${total.same} same), ${plural(total.notices, 'notice')}; nothing written\n`);
}
