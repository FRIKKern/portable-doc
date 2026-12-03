// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --since <ref>`: each doc's words, headings, links and images at a git commit
// and now, with the difference, docs added and removed, and a total. git runs without a shell.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from './check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { stats } from './doc-stats.js';
import { cell } from './stats-markdown.js';
import { UsageError, isNote, jsonText, load, parseDoc, readWords, utf8Text } from './shared.js';
import { shown } from './words.js';

export const MAX_SINCE_DOCS = 10_000;
const KEYS = ['words', 'headings', 'links', 'images'];
const BATCH_BYTES = 256 * 1024 * 1024; // the most blob bytes one git cat-file --batch run gives back

// git's stdout as bytes, run without a shell in `cwd`; null when it fails.
function git(args, cwd, input) {
  try {
    return execFileSync('git', args, { cwd, input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The repository the first input sits in, the commit, renames since it and its files: { top, commit, renamed, tree } or { error }. */
function repoAt(ref, first) {
  const dir = isFolder(first) ? path.resolve(first) : path.dirname(path.resolve(first));
  const top = git(['rev-parse', '--show-toplevel'], dir)?.toString('utf8').replace(/\n$/, '');
  if (!top) return { error: 'not in a git repository, so --since has no commit to read' };
  const commit = ref.startsWith('-') ? null : git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], top)?.toString().trim();
  if (!commit) return { error: `--since ${shown(ref)}: no such commit in this repository` };
  const renamed = new Map();
  const fields = (git(['diff', '-z', '--name-status', '-M', commit, '--'], top)?.toString('utf8') ?? '').split('\0');
  for (let i = 0; i < fields.length - 1; i += /^[RC]/.test(fields[i]) ? 3 : 2) if (fields[i][0] === 'R') renamed.set(fields[i + 2], fields[i + 1]);
  // Every file the commit holds, by its path from the top: its blob and size.
  const tree = new Map();
  for (const entry of (git(['ls-tree', '-r', '-l', '-z', '--full-tree', commit], top)?.toString('utf8') ?? '').split('\0')) {
    const m = /^\d+ blob (\S+) +(\d+)\t(.*)$/s.exec(entry);
    if (m) tree.set(m[3], { oid: m[1], size: Number(m[2]) });
  }
  return { top: fs.realpathSync(top), commit, renamed, tree };
}

/** The blobs `wanted` names ([{ oid, size }]), read in a few git runs: Map oid → bytes. */
function blobs(top, wanted) {
  const out = new Map();
  for (let i = 0; i < wanted.length; ) {
    const chunk = [];
    let bytes = 0;
    while (i < wanted.length && (!chunk.length || bytes + wanted[i].size <= BATCH_BYTES)) {
      bytes += wanted[i].size;
      chunk.push(wanted[i++]);
    }
    const got = git(['cat-file', '--batch'], top, `${chunk.map((b) => b.oid).join('\n')}\n`);
    for (let at = 0, k = 0; got && k < chunk.length; k++) {
      const end = got.indexOf(10, at);
      const [oid, type, size] = got.subarray(at, end).toString('utf8').split(' ');
      if (type !== 'blob') {
        at = end + 1;
        continue;
      }
      out.set(oid, got.subarray(end + 1, end + 1 + Number(size)));
      at = end + 1 + Number(size) + 1;
    }
  }
  return out;
}

const real = (file) => {
  try {
    return fs.realpathSync(path.resolve(file));
  } catch {
    return path.resolve(file);
  }
};
const fromTop = (top, file) => path.relative(top, real(file)).split(path.sep).join('/');
const counts = (doc) => Object.fromEntries(Object.entries(stats(doc)).filter(([k]) => KEYS.includes(k)));
const isDocPath = (p) => /\.(?:json|md|markdown)$/i.test(p) && path.posix.basename(p) !== CONFIG_FILE;
// A folder's docs now; none when every doc in it is gone.
const docsNow = (folder) => {
  try {
    return docsAndNotes(folder);
  } catch (error) {
    if (error instanceof UsageError) return [];
    throw error;
  }
};

/** A doc from bytes at the commit: { doc } or { failure }. */
async function docOf(rel, bytes) {
  let text;
  try {
    text = utf8Text(bytes).replace(/^﻿/, '');
  } catch (error) {
    return { failure: readWords(error) };
  }
  if (isNote(rel)) return { doc: (await import('./commands/import.js')).convert(text).doc };
  const parsed = parseDoc(rel, text);
  return parsed.failure ? { failure: parsed.failure.message } : { doc: parsed.doc };
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const change = (a = 0, b = 0) => `${a} → ${b}${a === b ? '' : ` (${signed(b - a)})`}`;
const changes = (r) => KEYS.map((k) => `${k} ${change(r.then?.[k], r.now?.[k])}`).join(', ');
const what = (r) => (r.status === 'added' || r.status === 'removed' ? r.status : r.was ? `renamed from ${r.was}` : r.status);
const docsLine = (t) => `${change(t.then.docs, t.now.docs)} docs (${t.added} added, ${t.removed} removed)`;

/** Runs `stats <inputs> --since <ref>` (with --all, --json or --markdown in `opts`); its exit code. */
export async function statsSince(ref, inputs, io, opts) {
  const repo = repoAt(ref, inputs[0]);
  if (repo.error) {
    io.stderr(`${repo.error}\n`);
    return 2;
  }
  const at = (f) => fromTop(repo.top, f);
  // A file gone from disk is left to the commit's side, where it shows as removed.
  const nowFiles = inputs.flatMap((f) => (isFolder(f) ? docsNow(f) : fs.existsSync(f) || !repo.tree.has(at(f)) ? [f] : []));
  const excluded = excluder(readConfig());
  const scope = inputs.map((f) => ({ input: f, rel: at(f), folder: isFolder(f) }));
  const under = (p, s) => (s.rel === '' || p.startsWith(`${s.rel}/`)) && !p.slice(s.rel ? s.rel.length + 1 : 0).split('/').slice(0, -1).some((d) => d.startsWith('.') || d === 'node_modules');
  const kept = (p) => {
    try {
      return !excluded(path.join(repo.top, p));
    } catch {
      return true; // its folder is gone, so no glob of today names it
    }
  };
  const thenPaths = [...repo.tree.keys()].filter((p) => isDocPath(p) && scope.some((s) => (s.folder ? under(p, s) : p === s.rel)) && kept(p));
  for (const [side, n] of [['now', nowFiles.length], ['at the commit', thenPaths.length]]) {
    if (n > MAX_SINCE_DOCS) throw new UsageError(`${n} docs ${side}, more than ${MAX_SINCE_DOCS} at once: give fewer files or folders`);
  }
  const pairs = nowFiles.map((file) => ({ file, rel: at(file), old: repo.renamed.get(at(file)) ?? at(file) }));
  const used = new Set(pairs.map((p) => p.old));
  const gone = thenPaths.filter((p) => !used.has(p));
  const bytes = blobs(repo.top, [...used, ...gone].map((p) => repo.tree.get(p)).filter((b) => b && b.size <= MAX_DOC_BYTES));
  // A path from the top named as the input that holds it names it, as a folder's docs are named now.
  const named = (p) => {
    const s = scope.find((x) => (x.folder ? x.rel === '' || p.startsWith(`${x.rel}/`) : p === x.rel));
    return shown(!s ? path.relative(process.cwd(), path.join(repo.top, p)) : s.folder ? path.join(s.input, s.rel ? p.slice(s.rel.length + 1) : p) : s.input);
  };
  const before = async (p) => {
    const b = repo.tree.get(p);
    if (!b) return {};
    if (b.size > MAX_DOC_BYTES) return { failure: 'over 32 MiB, not read' };
    return bytes.has(b.oid) ? { ...(await docOf(p, bytes.get(b.oid))), bytes: bytes.get(b.oid) } : { failure: 'cannot be read from git' };
  };
  let failed = false;
  const fail = (message) => {
    failed = true;
    io.stderr(`${message}\n`);
  };
  const rows = [];
  for (const { file, rel, old } of pairs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) {
      fail(`${shown(file)}: over 32 MiB, not read`);
      continue;
    }
    const input = await load(file, io, { markdown: true });
    if (input.failure) fail(`${input.name}: ${input.failure.message}`);
    const then = await before(old);
    if (then.failure) fail(`${old === rel ? input.name : named(old)}@${shown(ref)}: ${then.failure}`);
    if (input.failure || then.failure) continue;
    const same = then.doc && old === rel && fs.readFileSync(file).equals(then.bytes);
    const status = !then.doc ? 'added' : same ? 'unchanged' : 'changed';
    rows.push({ file: input.name, ...(old === rel || !then.doc ? {} : { was: named(old) }), status, then: then.doc ? counts(then.doc) : null, now: counts(input.doc) });
  }
  for (const p of gone) {
    const then = await before(p);
    if (then.failure) fail(`${named(p)}@${shown(ref)}: ${then.failure}`);
    else rows.push({ file: named(p), status: 'removed', then: counts(then.doc), now: null });
  }
  for (const r of rows) r.delta = Object.fromEntries(KEYS.map((k) => [k, (r.now?.[k] ?? 0) - (r.then?.[k] ?? 0)]));
  rows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  // The total is every doc's, listed or not: the folder's size then and now.
  const sum = (side) => Object.fromEntries([['docs', rows.filter((r) => r[side]).length], ...KEYS.map((k) => [k, rows.reduce((n, r) => n + (r[side]?.[k] ?? 0), 0)])]);
  const total = { then: sum('then'), now: sum('now'), added: rows.filter((r) => r.status === 'added').length, removed: rows.filter((r) => r.status === 'removed').length };
  total.delta = Object.fromEntries(['docs', ...KEYS].map((k) => [k, total.now[k] - total.then[k]]));
  const listed = opts.all ? rows : rows.filter((r) => r.status !== 'unchanged');
  if (opts.json) io.stdout(jsonText({ since: ref, docs: listed, total }));
  else if (opts.markdown) {
    const row = (c) => `| ${c.join(' | ')} |\n`;
    io.stdout(
      row(['File', 'Change', 'Docs', ...KEYS.map((k) => k[0].toUpperCase() + k.slice(1))]) +
        row(['---', '---', '---:', ...KEYS.map(() => '---:')]) +
        listed.map((r) => row([cell(r.file), cell(what(r)), '', ...KEYS.map((k) => change(r.then?.[k], r.now?.[k]))])).join('') +
        row(['**Total**', `${total.added} added, ${total.removed} removed`, change(total.then.docs, total.now.docs), ...KEYS.map((k) => change(total.then[k], total.now[k]))]),
    );
  } else {
    const head = listed.length ? listed.map((r) => `${r.file}: ${r.status === 'changed' && !r.was ? '' : `${what(r)}, `}${changes(r)}\n`).join('') : `no doc changed since ${shown(ref)}\n`;
    io.stdout(`${head}total: ${docsLine(total)}, ${changes(total)}\n`);
  }
  return failed ? 2 : 0;
}
