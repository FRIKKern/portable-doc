// SPDX-License-Identifier: Apache-2.0
// --dry-run for import and convert: the command runs as ever, its output pointed into a temporary folder,
// then each file it wrote there is said at its real place, new, would change or same; nothing is written there.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isFolder } from './check.js';
import { formatOf } from './import-formats.js';
import { UsageError, jsonText, sameFile } from './shared.js';
import { shown } from './words.js';

/** Each file under `root`, as paths relative to it, sorted; symlinks passed over. */
function filesIn(root, rel = '') {
  if (!fs.existsSync(path.join(root, rel))) return [];
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((entry) => {
    const name = path.join(rel, entry.name);
    return entry.isDirectory() ? filesIn(root, name) : entry.isSymbolicLink() ? [] : [name];
  });
}

/** What writing `bytes` at `dest` would do, in import --check's words: missing (a new file), differs or same. */
const stateOf = (dest, bytes) => (!fs.existsSync(dest) ? 'missing' : !isFolder(dest) && fs.readFileSync(dest).equals(bytes) ? 'same' : 'differs');
const SAID = { missing: 'new', differs: 'would change', same: 'same' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Run `write(out)`, the command with `out` in a temporary folder in place of its output `output` (a folder when
 * `isDir`), which gives { code, rows }: one { input, format, output, notices: { code: count }, error } per input,
 * its output a path under `out`. Then print each row with its state and each other file written there (images,
 * attachments) at its real place, and a total (--json: { ok, files, attachments }). Nothing is written beside `output`.
 */
export async function dryRun(output, isDir, write, io, json) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-'));
  try {
    const out = path.join(tmp, isDir ? 'out' : path.basename(output));
    const base = isDir ? out : tmp;
    const realBase = isDir ? output : path.dirname(output);
    const { code, rows } = await write(out);
    const rel = (p) => (typeof p === 'string' ? path.relative(base, p) : undefined);
    const states = new Map(filesIn(base).map((name) => [name, stateOf(path.join(realBase, name), fs.readFileSync(path.join(base, name)))]));
    const files = rows.map((row) => {
      const at = rel(row.output);
      return { input: row.input, format: row.format, output: at === undefined ? null : shown(path.join(realBase, at)), state: states.get(at) ?? null, notices: row.notices, ...(row.error ? { error: row.error } : {}) };
    });
    const named = new Set(rows.map((row) => rel(row.output)));
    const attachments = [...states].filter(([name]) => !named.has(name)).map(([name, state]) => ({ output: shown(path.join(realBase, name)), state }));
    if (json) {
      io.stdout(jsonText({ ok: code === 0, files, attachments }));
      return code;
    }
    const counted = (notices) => Object.entries(notices).map(([c, n]) => `${c} x${n}`).join(', ');
    let lines = '';
    for (const f of files) {
      if (f.error) {
        io.stderr(`${f.input}: ${f.error.message}\n`);
        continue;
      }
      const n = Object.values(f.notices).reduce((a, b) => a + b, 0);
      lines += `${f.input} (${f.format})${f.output ? ` -> ${f.output}: ${SAID[f.state] ?? 'not written'}` : ''}, ${plural(n, 'notice')}${n ? ` (${counted(f.notices)})` : ''}\n`;
    }
    for (const a of attachments) lines += `  ${a.output}: ${SAID[a.state]}\n`;
    const all = [...states.values()];
    const by = (s) => all.filter((x) => x === s).length;
    const notices = files.reduce((sum, f) => sum + Object.values(f.notices).reduce((a, b) => a + b, 0), 0);
    io.stdout(`${lines}total: ${plural(files.length, 'input')}, ${plural(all.length, 'file')} (${by('missing')} new, ${by('differs')} would change, ${by('same')} same), ${plural(notices, 'notice')}; nothing written\n`);
    return code;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Notices as { code: count }, id_added left out (it names an id given, not anything lost). */
export const countNotices = (notices = []) => {
  const counts = {};
  for (const n of notices) if (n.code !== 'id_added') counts[n.code] = (counts[n.code] ?? 0) + 1;
  return counts;
};

/**
 * import --dry-run: `runParsed(files, opts, io)` (import's own run after its flags are read) into a temporary
 * folder with --json, its rows read from that JSON; `io.onFormat` hears the format it picked for a file.
 */
export function dryRunImport(files, opts, io, runParsed) {
  const output = opts.output === '-' ? undefined : opts.output;
  if (output === undefined) throw new UsageError('--dry-run lists what import would write, so it needs -o');
  const other = ['watch', 'check', 'report'].find((k) => opts[k]);
  if (other) throw new UsageError(`--dry-run and --${other} do not go together`);
  const input = files[0];
  const isDir = input !== undefined && input !== '-' && fs.existsSync(input) && isFolder(input);
  if (isDir) {
    const inside = path.relative(path.resolve(input), path.resolve(output));
    if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  } else if (sameFile(input ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  // A folder row (Scrivener, a wiki) or an export (.enex) writes a folder too: -o names one when it is one or ends in a separator.
  const outIsDir = isDir || (fs.existsSync(output) && isFolder(output)) || /[/\\]$/.test(output);
  return dryRun(output, outIsDir, async (out) => {
    let said = '';
    let picked;
    const code = await runParsed(files, { ...opts, dryRun: undefined, output: out, json: true }, { ...io, stdout: (t) => (said += t), stderr: (t) => io.stderr(t.split(out).join(output)), onFormat: (id) => (picked = id) });
    let got;
    try {
      got = JSON.parse(said);
    } catch {
      got = { files: [] };
    }
    const byName = (file) => formatOf(file ?? '')?.id ?? 'markdown';
    const top = shown(input ?? '-');
    const entries = Array.isArray(got.files) ? got.files.filter((f) => f && typeof f === 'object') : [got];
    const rows = entries.map((e) => ({ input: e.file ?? got.file ?? top, format: e.file && e.file !== got.file ? byName(e.file) : picked ?? byName(input), output: e.output, notices: countNotices(e.notices), error: e.error }));
    // An export's own notices (not a doc's) on a row of its own, so none goes uncounted.
    if (Array.isArray(got.files) && got.notices?.length) rows.push({ input: got.file ?? top, format: picked ?? byName(input), notices: countNotices(got.notices) });
    return { code, rows };
  }, io, opts.json);
}
