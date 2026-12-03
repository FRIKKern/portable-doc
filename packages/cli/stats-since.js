// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit
// and now, with the difference, so a release note can say how much the docs grew.

import path from 'node:path';
import { MAX_DOCS, docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { isFolder } from './check.js';
import { stats } from './doc-stats.js';
import { cell } from './stats-markdown.js';
import { UsageError, jsonText, load } from './shared.js';
import { shown } from './words.js';

const KEYS = ['words', 'headings', 'links', 'images'];
const pick = (s) => Object.fromEntries(KEYS.map((k) => [k, s ? s[k] : 0]));
const sum = (list) => Object.fromEntries(KEYS.map((k) => [k, list.reduce((n, s) => n + (s ? s[k] : 0), 0)]));
const minus = (now, then) => Object.fromEntries(KEYS.map((k) => [k, (now ? now[k] : 0) - (then ? then[k] : 0)]));
const signed = (n) => (n > 0 ? `+${n}` : String(n));
/** One count then and now: '120 → 160 (+40)'. */
const change = (then, now, delta, k) => `${then ? then[k] : 0} → ${now ? now[k] : 0} (${signed(delta[k])})`;
const state = (d) => (d.then === null ? 'added' : d.now === null ? 'removed' : null);

/**
 * stats --since: read each doc in `files` now and, under its name at `ref` (its old name when git
 * sees a rename), then; docs deleted since `ref` under `inputs` count as removed. Returns the exit code.
 */
export async function statsSince(inputs, files, opts, io) {
  const ref = opts.since;
  if (!inputs.length || inputs.includes('-')) throw new UsageError('--since reads files or folders, not stdin');
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = since(ref, inputs[0]);
  if (repo.error) {
    io.stderr(`${repo.error}\n`);
    return 2;
  }
  const scope = inputs.map((f) => ({ rel: fromTop(repo.top, f), folder: isFolder(f) }));
  const inScope = (p) => scope.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const deleted = repo.deleted.filter((p) => isDocPath(p) && inScope(p));
  if (deleted.length > MAX_DOCS) throw new UsageError(`${deleted.length} docs deleted since ${shown(ref)}, more than ${MAX_DOCS} at once: give fewer folders`);
  let failed = false;
  const rows = [];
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
    rows.push({ file: input.name, then: old.doc ? pick(stats(old.doc)) : null, now: pick(stats(input.doc)) });
  }
  for (const rel of deleted) {
    const old = await docAt(repo.top, repo.commit, rel);
    if (old.failure) {
      failed = true;
      io.stderr(`${rel}@${shown(ref)}: ${old.failure}\n`);
      continue;
    }
    rows.push({ file: shown(path.relative(process.cwd(), path.join(repo.top, rel))), then: pick(old.doc ? stats(old.doc) : null), now: null });
  }
  rows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  for (const d of rows) d.delta = minus(d.now, d.then);
  const changed = rows.filter((d) => opts.all || state(d) || KEYS.some((k) => d.delta[k] !== 0));
  const then = sum(rows.map((d) => d.then));
  const now = sum(rows.map((d) => d.now));
  const total = {
    docs: { then: rows.filter((d) => d.then).length, now: rows.filter((d) => d.now).length },
    changed: rows.filter((d) => state(d) || KEYS.some((k) => d.delta[k] !== 0)).length,
    added: rows.filter((d) => state(d) === 'added').length,
    removed: rows.filter((d) => state(d) === 'removed').length,
    then,
    now,
    delta: minus(now, then),
  };
  const counts = `${total.docs.then} → ${total.docs.now} docs, ${total.changed} changed (${total.added} added, ${total.removed} removed)`;
  if (opts.json) io.stdout(jsonText({ since: ref, docs: changed, total }));
  else if (opts.markdown) {
    const row = (cells) => `| ${cells.join(' | ')} |\n`;
    const cells = (d) => KEYS.map((k) => change(d.then, d.now, d.delta, k));
    let out = row(['File', 'Words', 'Headings', 'Links', 'Images']) + row(['---', ...KEYS.map(() => '---:')]);
    for (const d of changed) out += row([`${cell(d.file)}${state(d) ? ` (${state(d)})` : ''}`, ...cells(d)]);
    io.stdout(`${out}${row([`**Total** (${counts})`, ...cells(total)])}`);
  } else {
    const line = (name, d) => `${name}: ${KEYS.map((k) => `${k} ${change(d.then, d.now, d.delta, k)}`).join(', ')}\n`;
    const out = changed.map((d) => line(`${d.file}${state(d) ? ` (${state(d)})` : ''}`, d)).join('');
    io.stdout(`${out || `no doc changed its counts since ${shown(ref)}\n`}${line(`total since ${shown(ref)}, ${counts}`, total)}`);
  }
  return failed ? 2 : 0;
}
