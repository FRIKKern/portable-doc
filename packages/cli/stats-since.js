// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit
// and now, with the difference, for a release note. Docs are read at the ref as anchors --since reads them.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MAX_DOCS, docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { docsAndNotes, isFolder } from './check.js';
import { stats } from './doc-stats.js';
import { cell } from './stats-markdown.js';
import { UsageError, jsonText, load } from './shared.js';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];
const counts = (doc) => {
  const s = stats(doc);
  return Object.fromEntries(KEYS.map((k) => [k, s[k]]));
};
const zero = Object.fromEntries(KEYS.map((k) => [k, 0]));
const deltaOf = (then, now) => Object.fromEntries(KEYS.map((k) => [k, (now ?? zero)[k] - (then ?? zero)[k]]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

/** Each blob's size at `commit`, by its path from the top of the repository. */
function sizesAt(top, commit) {
  let out = '';
  try {
    out = execFileSync('git', ['ls-tree', '-r', '-l', '-z', commit], { cwd: top, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return new Map();
  }
  // "<mode> blob <hash> <size>\t<path>", NUL between entries.
  return new Map(out.split('\0').filter(Boolean).map((e) => [e.slice(e.indexOf('\t') + 1), Number(e.slice(0, e.indexOf('\t')).trim().split(/\s+/)[3])]));
}

/**
 * The rows of `stats --since`: { docs: [{ file, from?, then, now, delta }], total, failed }, `then`
 * null for a doc added since `ref` and `now` null for one removed; unchanged docs only with `all`.
 */
export async function statsSince(inputs, ref, all, io) {
  if (!inputs.length || inputs.includes('-')) throw new UsageError('--since reads files or folders, not stdin');
  const files = inputs.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = since(ref, inputs[0]);
  if (repo.error) return { error: repo.error };
  const scope = inputs.map((f) => ({ rel: fromTop(repo.top, f), folder: isFolder(f) }));
  const inScope = (p) => scope.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const deleted = repo.deleted.filter((p) => isDocPath(p) && inScope(p));
  if (deleted.length > MAX_DOCS) throw new UsageError(`${deleted.length} docs removed since ${shown(ref)}, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const sizes = sizesAt(repo.top, repo.commit);
  const named = (rel) => shown(path.relative(process.cwd(), path.join(repo.top, rel)));
  let failed = false;
  let thenDocs = 0;
  const fail = (message) => {
    failed = true;
    io.stderr(`${message}\n`);
  };
  /** The doc at the ref under `rel`: { doc }, {} when it held none, or null when it failed. */
  const old = async (rel, name) => {
    if (sizes.has(rel) && ++thenDocs > MAX_DOCS) throw new UsageError(`more than ${MAX_DOCS} docs at ${shown(ref)}: give fewer files or folders`);
    const problem = (sizes.get(rel) ?? 0) > MAX_DOC_BYTES ? 'over 32 MiB, not read' : null;
    const got = problem ? { failure: problem } : await docAt(repo.top, repo.commit, rel);
    if (!got.failure) return got;
    fail(`${name}@${shown(ref)}: ${got.failure}`);
    return null;
  };
  const rows = [];
  const unchanged = new Set();
  for (const file of files) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) {
      fail(`${shown(file)}: over 32 MiB, not read`);
      continue;
    }
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      fail(`${input.name}: ${input.failure.message}`);
      continue;
    }
    const rel = fromTop(repo.top, file);
    const from = repo.renamed.get(rel);
    const was = await old(from ?? rel, input.name);
    if (!was) continue;
    const row = { file: input.name, ...(from ? { from: named(from) } : {}), then: was.doc === undefined ? null : counts(was.doc), now: counts(input.doc) };
    if (!from && was.doc !== undefined && JSON.stringify(was.doc) === JSON.stringify(input.doc)) unchanged.add(row);
    rows.push(row);
  }
  for (const rel of deleted) {
    const was = await old(rel, named(rel));
    if (was?.doc !== undefined) rows.push({ file: named(rel), then: counts(was.doc), now: null });
  }
  const sum = (side) => Object.fromEntries(KEYS.map((k) => [k, rows.reduce((n, r) => n + (r[side] ?? zero)[k], 0)]));
  const total = {
    docs: { then: rows.filter((r) => r.then).length, now: rows.filter((r) => r.now).length },
    added: rows.filter((r) => !r.then).length,
    removed: rows.filter((r) => !r.now).length,
    then: sum('then'),
    now: sum('now'),
  };
  total.delta = deltaOf(total.then, total.now);
  const docs = rows.filter((r) => all || !unchanged.has(r)).map((r) => ({ ...r, delta: deltaOf(r.then, r.now) }));
  return { docs, total, failed };
}

const status = (d) => (!d.then ? ' (added)' : !d.now ? ' (removed)' : d.from ? ` (renamed from ${d.from})` : '');
const change = (d, k) => `${(d.then ?? zero)[k]} → ${(d.now ?? zero)[k]} (${signed(d.delta[k])})`;
const totalName = (t) => `total: ${t.docs.then} → ${t.docs.now} docs (${t.added} added, ${t.removed} removed)`;

/** The rows as text: one line a doc, then the total line of every doc on either side. */
const textLine = (name, d) => `${name}: ${KEYS.map((k) => `${k} ${change(d, k)}`).join(', ')}\n`;
export const sinceText = ({ docs, total }) => docs.map((d) => textLine(`${d.file}${status(d)}`, d)).join('') + textLine(totalName(total), total);

/** The rows as a Markdown table to paste into release notes, the total as a bold last row. */
export function sinceTable({ docs, total }) {
  const row = (cells) => `| ${cells.join(' | ')} |\n`;
  let out = row(['File', 'Change', 'Words', 'Headings', 'Links', 'Images']) + row(['---', '---', '---:', '---:', '---:', '---:']);
  for (const d of docs) out += row([cell(d.file), cell(status(d).slice(2, -1) || 'changed'), ...KEYS.map((k) => change(d, k))]);
  return out + row(['**Total**', `${total.added} added, ${total.removed} removed`, ...KEYS.map((k) => change(total, k))]);
}

/** As JSON: { docs: [{ file, from?, then, now, delta }], total }. */
export const sinceJson = ({ docs, total }) => jsonText({ docs, total });
