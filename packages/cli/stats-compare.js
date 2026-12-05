// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --compare <ref>`: the docs' totals at a git commit and now, side by side with the
// change and its percent, overall and per folder, so a release note can say "docs went from 120 to 134".

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { docAt, fromTop, isDocPath, since } from './commands/anchors.js';
import { MAX_DOC_BYTES, MAX_DOCS } from './commands/rename.js';
import { minutes, stats } from './doc-stats.js';
import { fileInside, leftOf } from './import-file.js';
import { sectionStats } from './section-stats.js';
import { UsageError, isNote, isRenderable, parseDoc, readWords, utf8Text } from './shared.js';
import { folderOf } from './stats-folders.js';
import { shown } from './words.js';

export const KEYS = ['docs', 'words', 'minutes', 'sections', 'images', 'links'];

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const counts = (doc) => {
  const s = stats(doc);
  return { words: s.words, sections: sectionStats(blocksOf(doc)).filter((p) => p.heading !== null).length, images: s.images, links: s.links };
};

function gitPaths(args, top) {
  try {
    return new Set(execFileSync('git', args, { cwd: top, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8').split('\0').filter(Boolean));
  } catch {
    return null;
  }
}

// The real path of `file`, or of the folder that would hold it.
const realOf = (file) => fs.realpathSync(path.resolve(file));
const under = (root, at) => {
  const rel = path.relative(root, at);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

// A doc read now through fileInside: its real path is inside the folder given (no link out), at most 32 MiB.
async function docNow(root, rel, name) {
  const got = fileInside(root, rel, MAX_DOC_BYTES);
  if (!got) return { failure: `${name}: not a file` };
  if (got.left) return { failure: leftOf(name, got.left.replace('the export', 'the folder given')) };
  if (!got.data) return { failure: `${name}: over 32 MiB, not read` };
  let text;
  try {
    text = utf8Text(got.data).replace(/^\uFEFF/, '');
  } catch (error) {
    return { failure: `${name}: ${readWords(error)}` };
  }
  if (isNote(rel)) return { doc: (await import('./import.js')).convert(text).doc };
  const parsed = parseDoc(name, text);
  if (parsed.failure) return { failure: `${name}: ${parsed.failure.message}` };
  return isRenderable(parsed.doc) ? { doc: parsed.doc } : { failure: `${name}: not a doc` };
}

/** The sum of `list` (counts, or null for a doc not there) as { docs, words, minutes, sections, images, links }. */
function sum(list) {
  const t = { docs: 0, words: 0, minutes: 0, sections: 0, images: 0, links: 0 };
  for (const c of list.filter(Boolean)) {
    t.docs++;
    for (const k of ['words', 'sections', 'images', 'links']) t[k] += c[k];
  }
  t.minutes = minutes(t.words);
  return t;
}
const sides = (rows) => {
  const before = sum(rows.map((r) => r.before));
  const after = sum(rows.map((r) => r.after));
  return { before, after, diff: Object.fromEntries(KEYS.map((k) => [k, after[k] - before[k]])) };
};

/**
 * `inputs` (files and folders in one git repository; `files` their docs now, as listed) at `ref` and now:
 * { before, after, diff, folders? } or { error }. A doc git has not changed since `ref` is read once, now.
 */
export async function statsCompare(ref, inputs, files, io, levels) {
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = since(ref, inputs[0]);
  if (repo.error) return { error: repo.error.replace('--since', '--compare') };
  const roots = inputs.map((f) => {
    let real;
    try {
      real = realOf(f);
    } catch (error) {
      throw new UsageError(`${shown(f)}: ${readWords(error)}`);
    }
    if (!under(repo.top, real)) throw new UsageError(`${shown(f)} is outside the git repository, so it has no version at ${shown(ref)}`);
    const folder = fs.statSync(real).isDirectory();
    return { given: f, real: folder ? real : realOf(path.dirname(f)), folder, rel: fromTop(repo.top, real) };
  });
  const inScope = (p) => roots.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
  const changed = gitPaths(['diff', '-z', '--name-only', '--no-renames', repo.commit, '--'], repo.top);
  const then = gitPaths(['ls-tree', '-r', '-z', '--name-only', repo.commit], repo.top);
  if (!changed || !then) return { error: `--compare ${shown(ref)}: git could not list the files at that commit` };
  const named = (rel) => shown(path.isAbsolute(inputs[0]) ? path.join(repo.top, rel) : path.relative(process.cwd(), path.join(repo.top, rel)));
  const rows = [];
  let failed = false;
  const fail = (message) => {
    failed = true;
    io.stderr(`${message}\n`);
  };
  for (const file of files) {
    const root = roots.find((s) => (s.folder ? under(path.resolve(s.given), path.resolve(file)) : path.resolve(s.given) === path.resolve(file)));
    const rel = root.folder ? path.relative(path.resolve(root.given), path.resolve(file)) : path.basename(root.given);
    const now = await docNow(root.real, rel, shown(file));
    if (now.failure) {
      fail(now.failure);
      continue;
    }
    const at = fromTop(repo.top, path.join(root.real, rel));
    const was = repo.renamed.get(at) ?? at;
    const after = counts(now.doc);
    let before = null;
    if (!then.has(was)) before = null; // added since, or not in git yet
    else if (!changed.has(was) && was === at) before = after;
    else {
      const old = await docAt(repo.top, repo.commit, was);
      if (old.failure) {
        fail(`${shown(file)}@${shown(ref)}: ${old.failure}`);
        continue;
      }
      before = old.doc ? counts(old.doc) : null;
    }
    rows.push({ file, before, after });
  }
  for (const rel of repo.deleted.filter((p) => isDocPath(p) && inScope(p))) {
    const old = await docAt(repo.top, repo.commit, rel);
    if (old.failure) fail(`${named(rel)}@${shown(ref)}: ${old.failure}`);
    else if (old.doc) rows.push({ file: named(rel), before: counts(old.doc), after: null });
  }
  const result = sides(rows);
  if (levels !== undefined) {
    const folders = new Map();
    for (const r of rows) {
      const folder = folderOf(r.file, roots.filter((s) => s.folder).map((s) => s.given), levels);
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder).push(r);
    }
    result.folders = [...folders].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([folder, list]) => ({ folder, ...sides(list) }));
  }
  return { ...result, failed };
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));
/** The change as a percent of `before`: '+33%', '0%', or 'new' from nothing. */
export const percent = (before, diff) => (before === 0 ? (diff === 0 ? '0%' : 'new') : `${signed(Math.round((diff / before) * 100))}%`);

const table = ({ before, after, diff }) => {
  const rows = [['', 'Before', 'After', 'Change', 'Percent'], ...KEYS.map((k) => [k, String(before[k]), String(after[k]), signed(diff[k]), percent(before[k], diff[k])])];
  const widths = rows[0].map((_, i) => rows.reduce((w, r) => Math.max(w, r[i].length), 0));
  return rows.map((r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ').trimEnd() + '\n').join('');
};

/** The text: per folder (with --by folder) a table, then the total's. */
export function compareText(result, ref) {
  const folders = (result.folders ?? []).map((f) => `${shown(f.folder)}:\n${table(f)}\n`).join('');
  return `${folders}${result.folders ? 'total' : 'docs'} since ${shown(ref)}:\n${table(result)}`;
}
