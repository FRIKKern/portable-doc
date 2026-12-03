// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit and
// now, with the difference, so a release note can say how much the docs grew. Read as anchors --since reads.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { MAX_DOC_BYTES, MAX_DOCS } from './commands/rename.js';
import { stats } from './doc-stats.js';
import { UsageError, load } from './shared.js';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];
const counts = (doc) => {
  const s = stats(doc);
  return Object.fromEntries(KEYS.map((k) => [k, s[k]]));
};
const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - (b?.[k] ?? 0)]));
const tooBig = (file) => {
  try {
    return fs.statSync(file).size > MAX_DOC_BYTES;
  } catch {
    return false;
  }
};

/**
 * The docs under `inputs` (files and folders; `files` their docs now) at `ref` and now:
 * { rows: [{ file, was?, then, now, delta }], total: { then, now, delta }, failed } or { error }.
 * `then` is null for a doc added since, `now` null for one removed; unchanged docs are left out unless `all`.
 */
export async function statsSince(ref, inputs, files, io, all) {
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = since(ref, inputs[0]);
  if (repo.error) return { error: repo.error };
  const scope = inputs.map((f) => ({ rel: fromTop(repo.top, f), folder: isFolder(f) }));
  const inScope = (p) => scope.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const deleted = repo.deleted.filter((p) => isDocPath(p) && inScope(p));
  if (deleted.length > MAX_DOCS) throw new UsageError(`${deleted.length} docs removed since ${shown(ref)}, more than ${MAX_DOCS} at once: give fewer folders`);
  // A path that is no longer on disk, named as the inputs are: absolute, or from the working folder.
  const named = (rel) => shown(path.isAbsolute(inputs[0]) ? path.join(repo.top, rel) : path.relative(process.cwd(), path.join(repo.top, rel)));
  const docs = [];
  let failed = false;
  const fail = (name, message) => {
    failed = true;
    io.stderr(`${name}: ${message}\n`);
  };
  for (const file of files) {
    if (tooBig(file)) {
      fail(shown(file), 'over 32 MiB, not read');
      continue;
    }
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      fail(input.name, input.failure.message);
      continue;
    }
    const rel = fromTop(repo.top, file);
    const before = repo.renamed.get(rel);
    const old = await docAt(repo.top, repo.commit, before ?? rel);
    if (old.failure) {
      fail(`${input.name}@${shown(ref)}`, old.failure);
      continue;
    }
    docs.push({ file: input.name, ...(before ? { was: named(before) } : {}), then: old.doc ? counts(old.doc) : null, now: counts(input.doc) });
  }
  for (const rel of deleted) {
    const old = await docAt(repo.top, repo.commit, rel);
    if (old.failure) fail(`${named(rel)}@${shown(ref)}`, old.failure);
    else if (old.doc) docs.push({ file: named(rel), then: counts(old.doc), now: null });
  }
  const rows = docs.map((d) => ({ ...d, delta: minus(d.now ?? zero(), d.then) }));
  const sum = (side) => {
    const t = { docs: 0, ...zero() };
    for (const d of rows.filter((r) => r[side])) {
      t.docs++;
      for (const k of KEYS) t[k] += d[side][k];
    }
    return t;
  };
  const then = sum('then');
  const now = sum('now');
  const changed = (d) => !d.then || !d.now || d.was || KEYS.some((k) => d.delta[k] !== 0);
  return { rows: all ? rows : rows.filter(changed), total: { then, now, delta: minus(now, then) }, failed };
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const change = (then, now, k) => `${then ? then[k] : 0} → ${now ? now[k] : 0} (${signed((now ? now[k] : 0) - (then ? then[k] : 0))})`;
const kind = (d) => (!d.then ? 'added' : !d.now ? 'removed' : d.was ? `renamed from ${d.was}` : '');

/** The text: one line per doc, then the total line. */
export function sinceLines({ rows, total }, ref) {
  const line = (d) => `${d.file}: ${kind(d) ? `${kind(d)}, ` : ''}${KEYS.map((k) => `${k} ${change(d.then, d.now, k)}`).join(', ')}\n`;
  const docs = `${total.then.docs} → ${total.now.docs} docs`;
  const head = rows.length ? '' : `no doc changed since ${shown(ref)}\n`;
  return head + rows.map(line).join('') + `total: ${docs}, ${KEYS.map((k) => `${k} ${change(total.then, total.now, k)}`).join(', ')}\n`;
}

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const tableRow = (cells) => `| ${cells.join(' | ')} |\n`;

/** The same as a Markdown table for release notes, a bold Total row last. */
export function sinceTable({ rows, total }) {
  const head = tableRow(['File', 'Change', 'Words', 'Headings', 'Links', 'Images']) + tableRow(['---', '---', '---:', '---:', '---:', '---:']);
  const body = rows.map((d) => tableRow([cell(d.file), cell(kind(d)), ...KEYS.map((k) => change(d.then, d.now, k))])).join('');
  return head + body + tableRow(['**Total**', `${total.then.docs} → ${total.now.docs} docs`, ...KEYS.map((k) => change(total.then, total.now, k))]);
}
