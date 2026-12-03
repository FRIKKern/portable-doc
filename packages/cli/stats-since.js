// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit
// and now, with the difference, so a release note can say how much the docs grew.

import path from 'node:path';
import { MAX_DOCS, docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { isFolder } from './check.js';
import { stats } from './doc-stats.js';
import { UsageError, jsonText, load } from './shared.js';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];
const ZERO = { words: 0, headings: 0, links: 0, images: 0 };
const counts = (doc) => {
  const s = stats(doc);
  return { words: s.words, headings: s.headings, links: s.links, images: s.images };
};
const minus = (now, then) => Object.fromEntries(KEYS.map((k) => [k, (now ?? ZERO)[k] - (then ?? ZERO)[k]]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const change = (then, now, k) => `${(then ?? ZERO)[k]} → ${(now ?? ZERO)[k]} (${signed(minus(now, then)[k])})`;
const state = (r) => (r.then === null ? 'added' : r.now === null ? 'removed' : '');
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
// `rel` under `folder`, both from the top of the repository.
const inside = (folder, rel) => (folder === '' ? rel : rel.slice(folder.length + 1));
const moved = (r) => r.then === null || r.now === null || KEYS.some((k) => r.delta[k] !== 0);
const sum = (list) => Object.fromEntries(KEYS.map((k) => [k, list.reduce((n, c) => n + (c ?? ZERO)[k], 0)]));

/**
 * The rows of `stats <inputs> --since <ref>`: { rows, total, failed } with a row { file, then, now, delta }
 * for each doc whose counts differ (every doc with `all`), `then` null for a doc added since and
 * `now` null for one removed, and `failed` when a doc could not be read; or { error } outside a git repository or for a ref that is no commit.
 */
export async function statsSince(inputs, files, ref, all, io) {
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = since(ref, inputs[0]);
  if (repo.error) return { error: repo.error };
  const scope = inputs.map((f) => ({ rel: fromTop(repo.top, f), folder: isFolder(f) }));
  const inScope = (p) => scope.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const gone = repo.deleted.filter((p) => isDocPath(p) && inScope(p));
  if (gone.length > MAX_DOCS) throw new UsageError(`${gone.length} docs removed since ${shown(ref)}, more than ${MAX_DOCS} at once: give fewer folders`);
  const every = [];
  let failed = false;
  for (const file of files) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const rel = fromTop(repo.top, file);
    const old = await docAt(repo.top, repo.commit, repo.renamed.get(rel) ?? rel);
    if (old.failure) {
      failed = true;
      io.stderr(`${input.name}@${shown(ref)}: ${old.failure}\n`);
      continue;
    }
    every.push({ file: input.name, then: old.doc ? counts(old.doc) : null, now: counts(input.doc) });
  }
  for (const rel of gone) {
    const old = await docAt(repo.top, repo.commit, rel);
    // Named under the folder it was given in, as the docs on disk are.
    const at = scope.findIndex((s) => s.folder && (s.rel === '' || rel.startsWith(`${s.rel}/`)));
    const name = shown(at === -1 ? inputs[scope.findIndex((s) => s.rel === rel)] : path.join(inputs[at], s0(scope[at].rel, rel)));
    if (old.failure) {
      failed = true;
      io.stderr(`${name}@${shown(ref)}: ${old.failure}\n`);
    } else if (old.doc) every.push({ file: name, then: counts(old.doc), now: null });
  }
  const withDelta = every.map((r) => ({ ...r, delta: minus(r.now, r.then) }));
  const rows = all ? withDelta : withDelta.filter(moved);
  const then = sum(every.map((r) => r.then));
  const now = sum(every.map((r) => r.now));
  const total = { docs: every.length, changed: withDelta.filter(moved).length, added: every.filter((r) => r.then === null).length, removed: every.filter((r) => r.now === null).length, then, now, delta: minus(now, then) };
  return { rows, total, failed };
}

const changes = (r) => KEYS.map((k) => `${k} ${change(r.then, r.now, k)}`).join(', ');
const totalWords = (t) => `${t.docs} ${t.docs === 1 ? 'doc' : 'docs'}, ${t.changed} changed (${t.added} added, ${t.removed} removed)`;

/** The text, --json or --markdown output of `stats --since <ref>`. */
export function sinceOutput({ rows, total }, ref, format) {
  if (format === 'json') return jsonText({ since: ref, docs: rows, total });
  if (format === 'markdown') {
    const row = (cells) => `| ${cells.join(' | ')} |\n`;
    let out = row(['File', 'Change', 'Words', 'Headings', 'Links', 'Images']) + row(['---', '---', '---:', '---:', '---:', '---:']);
    for (const r of rows) out += row([cell(r.file), state(r) || 'changed', ...KEYS.map((k) => change(r.then, r.now, k))]);
    return out + row(['**Total**', cell(totalWords(total)), ...KEYS.map((k) => change(total.then, total.now, k))]);
  }
  const lines = rows.map((r) => `${r.file}: ${state(r) ? `${state(r)}, ` : ''}${changes(r)}\n`).join('');
  return `${lines || `no doc changed since ${shown(ref)}\n`}total since ${shown(ref)}: ${totalWords(total)}, ${changes(total)}\n`;
}
