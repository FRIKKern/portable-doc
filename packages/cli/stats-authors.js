// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --authors`: who wrote how much of the docs, by words in the blocks each person
// last changed. Each doc's top-level blocks are blamed as `blame` blames them (./blame-core.js), so a
// commit that only re-indents or reorders keys gives its author nothing.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { blameVersions, commits, docAt, git } from './blame-core.js';
import { isFolder, jsonFiles } from './check.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { wordCount } from './doc-stats.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const MAX_AUTHOR_DOCS = 2000;
export const MAX_DOC_COMMITS = 500;

// A block the text writer cannot read (not a block at all) has no words.
function wordsOf(block) {
  try {
    return wordCount(toPlainText([block]));
  } catch {
    return 0;
  }
}

/** The first version in `rows` over 32 MiB, sized by one git cat-file call; null when none is. */
function oversized(rows, dir) {
  const named = rows.filter((r) => r.path !== null);
  if (!named.length) return null;
  let sizes;
  try {
    const input = named.map((r) => `${r.commit}:${r.path}\n`).join('');
    sizes = execFileSync('git', ['cat-file', '--batch-check=%(objectsize)'], { cwd: dir, input, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 1 << 26 }).toString().split('\n');
  } catch {
    return null;
  }
  return named.find((_, i) => Number(sizes[i]) > MAX_DOC_BYTES) ?? null;
}

/** Most words first, then most blocks, then by name. */
const ranked = (list) => [...list].sort((a, b) => b.words - a.words || b.blocks - a.blocks || (a.author < b.author ? -1 : a.author > b.author ? 1 : 0));

/** One doc's authors, ranked: [{ author, emails, words, blocks }]; null when no commit holds a doc there. */
function docAuthors(file) {
  const dir = path.dirname(path.resolve(file));
  const rows = commits(file, dir) ?? [];
  if (rows.length > MAX_DOC_COMMITS) throw new UsageError(`${shown(file)}: ${rows.length} commits, more than ${MAX_DOC_COMMITS} read for one doc: give the docs with a shorter history`);
  const big = oversized(rows, dir);
  if (big) throw new UsageError(`${shown(file)}: its version at ${big.short} is over 32 MiB, not read`);
  const blamed = blameVersions(rows.map((row) => ({ commit: row, doc: docAt(row, dir) })));
  if (!blamed) return null;
  const by = new Map();
  for (const { block, commit } of blamed.rows) {
    if (!by.has(commit.author)) by.set(commit.author, { author: commit.author, emails: new Set(), words: 0, blocks: 0 });
    const a = by.get(commit.author);
    a.emails.add(commit.email);
    a.words += wordsOf(block);
    a.blocks++;
  }
  return ranked(by.values());
}

/**
 * The authors of the docs under `inputs` (files and folders): { authors: [{ author, emails, words,
 * blocks, docs }], docs: [{ file, author, words, total }], lists } or { error } outside a git repository;
 * `lists` maps each doc's file name to its ranked authors.
 * `docs` of an author are the docs where they hold the most words; a doc no commit holds is left out.
 */
export function statsAuthors(inputs, io) {
  for (const f of inputs) {
    const dir = isFolder(f) ? path.resolve(f) : path.dirname(path.resolve(f));
    if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: `${shown(f)}: not in a git repository, so it has no history` };
  }
  const files = inputs.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  if (files.length > MAX_AUTHOR_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_AUTHOR_DOCS} at once for --authors: give fewer files or folders`);
  const totals = new Map();
  const docs = [];
  const lists = new Map(); // each doc's ranked authors, for --by folder
  for (const file of files) {
    const list = docAuthors(file);
    if (!list) {
      io.stderr(`${shown(file)}: no commit holds a doc there, left out\n`);
      continue;
    }
    lists.set(shown(file), list);
    const top = list[0] ?? null;
    docs.push({ file: shown(file), author: top?.author ?? null, words: top?.words ?? 0, total: list.reduce((n, a) => n + a.words, 0) });
    for (const a of list) {
      if (!totals.has(a.author)) totals.set(a.author, { author: a.author, emails: new Set(), words: 0, blocks: 0, docs: [] });
      const t = totals.get(a.author);
      for (const e of a.emails) t.emails.add(e);
      t.words += a.words;
      t.blocks += a.blocks;
    }
    if (top) totals.get(top.author).docs.push(shown(file));
  }
  return { authors: ranked(totals.values()).map((a) => ({ ...a, emails: [...a.emails].sort() })), docs, lists };
}

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const named = (a, emails) => (emails ? `${shown(a.author)} <${a.emails.map(shown).join(', ')}>` : shown(a.author));

/** The text: one line per author, and with `byDoc` a blank line, then one line per doc. */
export function authorLines({ authors, docs }, { byDoc, emails }) {
  if (!authors.length && !docs.length) return 'no committed doc to count\n';
  const most = (a) => (a.docs.length ? `, holds the most of ${a.docs.join(', ')}` : '');
  const out = authors.map((a) => `${named(a, emails)}: ${counted(a.words, 'word')}, ${counted(a.blocks, 'block')}${most(a)}\n`).join('');
  if (!byDoc) return out;
  return `${out}\n${docs.map((d) => `${d.file}: ${d.author === null ? 'no blocks' : `${shown(d.author)}, ${d.words} of ${counted(d.total, 'word')}`}\n`).join('')}`;
}

/** The JSON rows: { author, words, blocks, docs }, emails too with `emails`. */
export const authorRows = (authors, emails) => authors.map(({ emails: list, ...a }) => ({ author: a.author, ...(emails ? { emails: list } : {}), words: a.words, blocks: a.blocks, docs: a.docs }));
