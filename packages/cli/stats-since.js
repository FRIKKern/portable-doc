// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit and
// now, with docs added, removed and renamed (git's rename detection), so a release note says how much the docs grew.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from './check.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './commands/rename.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { stats } from './doc-stats.js';
import { UsageError, isNote, jsonText, parseDoc, readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

const COUNTS = ['words', 'headings', 'links', 'images'];
const CHUNK = 256 * 1024 * 1024; // blob bytes one git cat-file run reads
const git = (args, cwd, input) => spawnSync('git', args, { cwd, input, maxBuffer: 1 << 30 });
const said = (r) => (r.status === 0 ? r.stdout.toString('utf8') : null);
const slash = (p) => p.split(path.sep).join('/');
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// A path with symlinks resolved, as git names the checkout; a file gone from disk by its folder.
const real = (f) => (fs.existsSync(f) ? fs.realpathSync(f) : path.join(real(path.dirname(path.resolve(f))), path.basename(f)));
const minus = (now, then) => Object.fromEntries(COUNTS.map((k) => [k, (now?.[k] ?? 0) - (then?.[k] ?? 0)]));

/** A target's docs on disk, as stats walks a folder; none when it holds none or is gone. */
function onDisk(target) {
  if (!isFolder(target)) return fs.existsSync(target) ? [target] : [];
  try {
    return docsAndNotes(target);
  } catch (error) {
    if (error instanceof UsageError) return [];
    throw error;
  }
}

/** git diff -z --name-status as { changed, renamed }: every path named, and each renamed doc's new path to its old one. */
function changes(text) {
  const [changed, renamed, parts] = [new Set(), new Map(), text.split('\0')];
  for (let i = 0; parts[i]; ) {
    const two = /^[RC]/.test(parts[i]);
    for (let k = 1; k <= (two ? 2 : 1); k++) changed.add(parts[i + k]);
    if (parts[i].startsWith('R')) renamed.set(parts[i + 2], parts[i + 1]);
    i += two ? 3 : 2;
  }
  return { changed, renamed };
}

/** Each blob in `wanted` ([{ oid, size }]) as bytes by oid, read by git cat-file --batch a chunk at a time. */
function blobs(wanted, top) {
  const got = new Map();
  for (let i = 0, j; i < wanted.length; i = j) {
    j = i;
    for (let size = 0; j < wanted.length && (j === i || size + wanted[j].size <= CHUNK); j++) size += wanted[j].size;
    const r = git(['cat-file', '--batch'], top, wanted.slice(i, j).map((b) => `${b.oid}\n`).join(''));
    if (r.status !== 0) throw new UsageError('--since: git cat-file failed');
    let at = 0;
    for (const b of wanted.slice(i, j)) {
      at = r.stdout.indexOf(10, at) + 1; // past "<oid> blob <size>\n"
      got.set(b.oid, r.stdout.subarray(at, at + b.size));
      at += b.size + 1;
    }
  }
  return got;
}

/** A doc's counts from its bytes, a note imported as import reads it: { counts } or { error }. */
async function countsOf(name, bytes) {
  if (bytes.length > MAX_DOC_BYTES) return { error: 'is over 32 MiB' };
  let doc;
  try {
    const text = utf8Text(bytes).replace(/^\uFEFF/, '');
    const parsed = isNote(name) ? (await import('./commands/import.js')).convert(text) : parseDoc(name, text);
    if (parsed.failure) return { error: parsed.failure.message };
    doc = parsed.doc;
  } catch (error) {
    return { error: readWords(error) };
  }
  const s = stats(doc);
  return { counts: Object.fromEntries(COUNTS.map((k) => [k, s[k]])) };
}

/**
 * Every doc under `files` (the current folder when none) at commit `ref` and now:
 * { rows: [{ file, from?, status, then, now, delta }], total, errors }. A doc the same at the ref
 * and now is left out unless `all`. Throws UsageError outside git or for an unknown ref.
 */
export async function sinceRows(ref, files, all) {
  const targets = files.length ? files : ['.'];
  const base = isFolder(targets[0]) ? real(targets[0]) : path.dirname(real(targets[0]));
  if (said(git(['rev-parse', '--is-inside-work-tree'], base))?.trim() !== 'true') throw new UsageError('--since needs a git checkout, and this folder is not in one');
  const commit = ref.startsWith('-') ? null : said(git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], base))?.trim();
  if (!commit) throw new UsageError(`--since ${shown(ref)}: no such commit in this checkout`);
  const top = fs.realpathSync(said(git(['rev-parse', '--show-toplevel'], base)).replace(/\n$/, ''));
  // Each target from the top of the checkout; a doc is named by its path under the target as given.
  const roots = targets.map((given) => {
    const at = slash(path.relative(top, real(given)));
    if (at === '..' || at.startsWith('../') || path.isAbsolute(at)) throw new UsageError(`${shown(given)} is not in the git checkout of ${shown(targets[0])}`);
    return { given, at };
  });
  const under = (p) => roots.find((r) => r.at === '' || p === r.at || p.startsWith(`${r.at}/`));
  const nameOf = (p) => (under(p).at === p ? under(p).given : path.join(under(p).given, path.posix.relative(under(p).at, p)));
  const specs = roots.map((r) => r.at || '.');
  const tooMany = (side) => new UsageError(`--since reads at most 10,000 docs on each side, and ${side} holds more; give a smaller folder`);

  const now = new Map(); // path from the top -> file on disk
  for (const r of roots) for (const f of onDisk(r.given)) now.set(slash(path.relative(top, real(f))), f);
  if (now.size > MAX_DOCS) throw tooMany('the working tree');
  // The ref's side, walked as stats walks a folder: no dot folders, node_modules, portable-doc.json or excluded files.
  const listed = said(git(['ls-tree', '-r', '-l', '-z', commit, '--', ...specs], top)) ?? '';
  const excluded = excluder(readConfig());
  const skipped = (p) => {
    if (path.posix.relative(under(p).at, p).split('/').slice(0, -1).some((f) => f.startsWith('.') || f === 'node_modules') || path.posix.basename(p) === CONFIG_FILE) return true;
    try {
      return excluded(path.join(top, p));
    } catch {
      return false; // its folder is gone from disk
    }
  };
  const then = new Map(); // path from the top -> { oid, size }
  for (const entry of listed.split('\0')) {
    const m = /^\d+ blob ([0-9a-f]+) +(\d+)\t(.*\.(?:json|md|markdown))$/s.exec(entry);
    if (m && under(m[3]) && !skipped(m[3])) then.set(m[3], { oid: m[1], size: Number(m[2]) });
  }
  if (then.size > MAX_DOCS) throw tooMany(shown(ref));
  const { changed, renamed } = changes(said(git(['diff', '-M', '--name-status', '-z', commit, '--', ...specs], top)) ?? '');

  const pairs = [];
  for (const p of [...now.keys()].sort(byName)) {
    const from = renamed.get(p);
    const old = from !== undefined && then.has(from) && !now.has(from) ? from : then.has(p) ? p : null;
    const status = old === null ? 'added' : old !== p ? 'renamed' : changed.has(p) ? 'changed' : 'unchanged';
    if (status !== 'unchanged' || all) pairs.push({ now: p, then: old, status });
    if (old !== null) then.get(old).used = true;
  }
  for (const [p, blob] of then) if (!blob.used && !now.has(p)) pairs.push({ now: null, then: p, status: 'removed' });

  const bytes = blobs(pairs.filter((x) => x.then !== null && then.get(x.then).size <= MAX_DOC_BYTES).map((x) => then.get(x.then)), top);
  const [rows, errors] = [[], []];
  for (const x of pairs) {
    const file = nameOf(x.now ?? x.then);
    const old = x.then === null ? {} : await countsOf(x.then, bytes.get(then.get(x.then).oid) ?? { length: Infinity });
    if (old.error) errors.push({ file: `${nameOf(x.then)}@${ref}`, message: old.error });
    let fresh = {};
    try {
      if (x.now !== null) fresh = fs.statSync(now.get(x.now)).size > MAX_DOC_BYTES ? { error: 'is over 32 MiB' } : await countsOf(x.now, fs.readFileSync(now.get(x.now)));
    } catch (error) {
      fresh = { error: readWords(error) };
    }
    if (fresh.error) errors.push({ file, message: fresh.error });
    if (old.error || fresh.error) continue;
    const [a, b] = [old.counts ?? null, fresh.counts ?? null];
    rows.push({ file, ...(x.status === 'renamed' ? { from: nameOf(x.then) } : {}), status: x.status, then: a, now: b, delta: minus(b, a) });
  }
  rows.sort((a, b) => byName(a.file, b.file));
  const sum = (side) => Object.fromEntries(COUNTS.map((k) => [k, rows.reduce((n, r) => n + (r[side]?.[k] ?? 0), 0)]));
  const count = (status) => rows.filter((r) => r.status === status).length;
  const total = { docs: rows.length, added: count('added'), removed: count('removed'), then: sum('then'), now: sum('now') };
  return { rows, total: { ...total, delta: minus(total.now, total.then) }, errors };
}

const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
const change = (r, k) => `${r.then?.[k] ?? 0} → ${r.now?.[k] ?? 0} (${sign(r.delta[k])})`;
const what = (r) => (r.status === 'added' || r.status === 'removed' ? ` (${r.status})` : r.from !== undefined ? ` (was ${shown(r.from)})` : '');
const totalWords = (t) => `${t.docs} doc${t.docs === 1 ? '' : 's'}, ${t.added} added, ${t.removed} removed`;
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const tableRow = (cells) => `| ${cells.join(' | ')} |\n`;

/** The rows as text, a Markdown table or JSON. */
export function sinceOutput({ rows, total }, ref, { json, markdown }) {
  if (json) return jsonText({ since: ref, docs: rows, total });
  if (markdown) {
    const head = tableRow(['File', 'Words', 'Headings', 'Links', 'Images']) + tableRow(['---', '---:', '---:', '---:', '---:']);
    const body = rows.map((r) => tableRow([cell(shown(r.file) + what(r))].concat(COUNTS.map((k) => change(r, k))))).join('');
    return head + body + tableRow([`**Total** (${totalWords(total)})`].concat(COUNTS.map((k) => change(total, k))));
  }
  const parts = (r) => COUNTS.map((k) => `${k} ${change(r, k)}`).join(', ');
  if (!rows.length) return `no doc changed since ${shown(ref)}\n`;
  return rows.map((r) => `${shown(r.file)}${what(r)}: ${parts(r)}\n`).join('') + `total: ${totalWords(total)}: ${parts(total)}\n`;
}

/** stats --since: refuses the flags it does not go with, prints, and gives the exit code. */
export async function sinceRun(files, opts, io) {
  if (opts.since === undefined) throw new UsageError('--all goes with --since');
  const other = ['csv', 'sections', 'readability', 'top', 'near'].find((k) => opts[k] !== undefined);
  if (other) throw new UsageError(`--since cannot be used with --${other}`);
  if (files.includes('-')) throw new UsageError('--since reads docs from git and the disk, not stdin');
  const got = await sinceRows(opts.since, files, Boolean(opts.all));
  for (const e of got.errors) io.stderr(`${shown(e.file)}: ${e.message}\n`);
  io.stdout(sinceOutput(got, opts.since, opts));
  return got.errors.length ? 2 : 0;
}
