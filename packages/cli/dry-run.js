// SPDX-License-Identifier: Apache-2.0
// --dry-run for import and convert: the command runs its own code with the output staged in a temporary
// folder; each file it wrote there is listed at its real path, new, changed or same, then dropped, so nothing is written.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

/**
 * Run `use(staged, real)` with `output` staged under a fresh temporary folder: `staged` is the path to write instead,
 * `real(p)` turns a path under the stage back into the one it stands for. The folder is removed after, whatever happens.
 */
export async function staged(output, use) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-')));
  try {
    return await use(path.join(tmp, path.basename(path.resolve(output))), (p) => path.join(path.dirname(output), path.relative(tmp, p)), tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A usage error when `output` is inside the folder `input` (or is it), as a real run refuses. */
export function notInside(input, output) {
  const inside = path.relative(path.resolve(input), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('the output folder cannot be inside the input folder');
}

// Every file under `root`, sorted; a symlink is not a file written.
const under = (root) => fs.readdirSync(root, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name)).sort();

// new when nothing is there, same when the bytes match, else changed.
const stateOf = (real, bytes) => (!fs.existsSync(real) ? 'new' : fs.statSync(real).isFile() && fs.readFileSync(real).equals(bytes) ? 'same' : 'changed');

/**
 * The rows of a dry run from `inputs` ([{ input, format, output (staged), notices: { code: count } }]): each input's real
 * output, its state, its notices and the other files written beside it whose name starts with the output's
 * (a-images/, a-cell-1.png); a file no output claims is one of `others`.
 */
export function dryRows(inputs, tmp, real) {
  const files = fs.existsSync(tmp) ? under(tmp) : [];
  const stem = (p) => path.join(path.dirname(p), path.basename(p, path.extname(p)));
  const rows = inputs.map(({ input, format, output, notices }) => {
    const at = path.resolve(output);
    return { input, format, output: shown(real(at)), state: fs.existsSync(at) ? stateOf(real(at), fs.readFileSync(at)) : 'not written', notices, attachments: [], at };
  });
  const others = [];
  for (const file of files) {
    if (rows.some((r) => r.at === file)) continue;
    const owner = rows.filter((r) => file.startsWith(stem(r.at))).sort((a, b) => b.at.length - a.at.length)[0];
    (owner ? owner.attachments : others).push({ path: shown(real(file)), state: stateOf(real(file), fs.readFileSync(file)) });
  }
  return { rows: rows.map(({ at, ...row }) => row), others };
}

/** `notices` counted by code, id_added (--ids naming an id given) left out. */
export function counted(notices) {
  const counts = {};
  for (const n of notices) if (n.code !== 'id_added') counts[n.code] = (counts[n.code] ?? 0) + 1;
  return counts;
}

const count = (notices) => Object.values(notices).reduce((a, b) => a + b, 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The rows as one line each (attachments under it) and a total, or with `json` as { ok, files, others }. */
export function printDry({ rows, others }, ok, json, io) {
  if (json) return io.stdout(jsonText({ ok, files: rows, others }));
  const said = (n) => (count(n) ? `${plural(count(n), 'notice')} (${Object.entries(n).map(([c, k]) => `${c} ${k}`).join(', ')})` : '0 notices');
  const lines = [];
  for (const r of rows) {
    lines.push(`${r.input} (${r.format}) -> ${r.output}: ${r.state}, ${said(r.notices)}\n`);
    for (const a of r.attachments) lines.push(`  + ${a.path}: ${a.state}\n`);
  }
  for (const a of others) lines.push(`+ ${a.path}: ${a.state}\n`);
  const all = [...rows, ...rows.flatMap((r) => r.attachments), ...others];
  const by = (s) => all.filter((x) => x.state === s).length;
  lines.push(`total: ${plural(rows.length, 'file')}, ${plural(all.length - rows.length, 'attachment')}; ${by('new')} new, ${by('changed')} changed, ${by('same')} same; ${plural(rows.reduce((a, r) => a + count(r.notices), 0), 'notice')}; nothing written\n`);
  io.stdout(lines.join(''));
}
