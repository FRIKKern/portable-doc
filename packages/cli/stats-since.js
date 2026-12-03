// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit
// and now, with the difference, so a release note can say how much the docs grew. The docs at the
// commit are read as `anchors --since` reads them, renames followed by git's rename detection.

import path from 'node:path';
import { MAX_DOCS, docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { isFolder } from './check.js';
import { stats } from './doc-stats.js';
import { load } from './shared.js';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];
const counts = (doc) => {
  const s = stats(doc);
  return Object.fromEntries(KEYS.map((k) => [k, s[k]]));
};
const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
const minus = (now, then) => Object.fromEntries(Object.keys(now).map((k) => [k, (now?.[k] ?? 0) - (then?.[k] ?? 0)]));
const byFile = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);

/**
 * Every doc in `files` (now) and in the folders and files of `inputs` at `ref`: { rows, total, more }
 * or { error }. A row is { file, then, now, delta }, `then` null for a doc added since, `now` null
 * for one deleted; `more` counts the unchanged docs left out (all of them kept with `all`).
 */
export async function statsSince(inputs, files, ref, io, all = false) {
  const repo = since(ref, inputs[0]);
  if (repo.error) return { error: repo.error };
  const scope = inputs.map((f) => ({ arg: f, rel: fromTop(repo.top, f), folder: isFolder(f) }));
  const holder = (p) => scope.find((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const deleted = repo.deleted.filter((p) => isDocPath(p) && holder(p));
  if (deleted.length + files.length > MAX_DOCS) return { error: `more than ${MAX_DOCS} docs then and now: give fewer files or folders` };
  const rows = [];
  let failed = false;
  const fail = (name, message) => {
    failed = true;
    io.stderr(`${name}: ${message}\n`);
  };
  const gone = new Set(deleted);
  for (const file of files) {
    if (gone.has(fromTop(repo.top, file))) continue; // a file given by name and deleted since: a row below
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      fail(input.name, input.failure.message);
      continue;
    }
    const rel = fromTop(repo.top, file);
    const old = await docAt(repo.top, repo.commit, repo.renamed.get(rel) ?? rel);
    if (old.failure) fail(`${input.name}@${shown(ref)}`, old.failure);
    else rows.push({ file: input.name, then: old.doc ? counts(old.doc) : null, now: counts(input.doc) });
  }
  // A deleted doc is named as the folder given would have named it; one that was no doc then is skipped.
  for (const rel of deleted) {
    const s = holder(rel);
    const name = s.folder ? path.join(s.arg, (s.rel === '' ? rel : rel.slice(s.rel.length + 1)).split('/').join(path.sep)) : s.arg;
    const old = await docAt(repo.top, repo.commit, rel);
    if (old.doc) rows.push({ file: shown(name), then: counts(old.doc), now: null });
  }
  for (const r of rows) r.delta = minus(r.now ?? zero(), r.then ?? zero());
  const sum = (side) => rows.reduce((t, r) => (r[side] ? { docs: t.docs + 1, ...Object.fromEntries(KEYS.map((k) => [k, t[k] + r[side][k]])) } : t), { docs: 0, ...zero() });
  const then = sum('then');
  const now = sum('now');
  const shownRows = rows.filter((r) => all || !r.then || !r.now || KEYS.some((k) => r.delta[k] !== 0)).sort(byFile);
  return { rows: shownRows, total: { then, now, delta: minus(now, then) }, more: rows.length - shownRows.length, failed };
}

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const change = (r) => (!r.then ? 'added' : !r.now ? 'deleted' : KEYS.some((k) => r.delta[k] !== 0) ? 'changed' : 'unchanged');
const cells = (r) => KEYS.map((k) => `${r.then?.[k] ?? 0} → ${r.now?.[k] ?? 0} (${signed(r.delta[k])})`);

/** The rows and total as text: one line a doc, then the total line. */
export function sinceText({ rows, total, more }, ref) {
  const line = (r) => `${r.file} (${change(r)}): ${KEYS.map((k, i) => `${k} ${cells(r)[i]}`).join(', ')}\n`;
  const docs = `${total.then.docs} → ${total.now.docs} docs (${signed(total.delta.docs)})`;
  const left = more ? `; ${more} unchanged left out` : '';
  return rows.map(line).join('') + `total since ${shown(ref)}: ${docs}, ${KEYS.map((k, i) => `${k} ${cells(total)[i]}`).join(', ')}${left}\n`;
}

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const row = (list) => `| ${list.join(' | ')} |\n`;

/** The rows and total as a Markdown table for release notes, a bold Total row last. */
export function sinceTable({ rows, total }) {
  let out = row(['File', 'Change', 'Words', 'Headings', 'Links', 'Images']) + row(['---', '---', '---:', '---:', '---:', '---:']);
  for (const r of rows) out += row([cell(r.file), change(r), ...cells(r)]);
  return out + row(['**Total**', `${total.then.docs} → ${total.now.docs} docs`, ...cells(total)]);
}
