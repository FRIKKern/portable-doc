// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --authors`: who wrote how much of the docs, as words in the blocks each person
// last changed. Each doc is blamed by block as blame does (./blame-core.js), so a commit that only
// reformats gives its author nothing.

import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { blameVersions, blobAt, commits, docFrom, git } from './blame-core.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { wordCount } from './doc-stats.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const MAX_AUTHOR_DOCS = 2000;
export const MAX_AUTHOR_COMMITS = 500;

// A block the text writer cannot read (not a block at all) has no words.
function wordsOf(block) {
  try {
    return wordCount(toPlainText([block]));
  } catch {
    return 0;
  }
}

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const most = (a, b) => b.words - a.words || byName(a.key, b.key);

/**
 * Each doc in `files` blamed by block, each top-level block's words summed to its last author:
 * { authors: [{ author, email?, words, blocks, docs: [{ file, words }] }], docs: [{ file, author, email?, words, total }] }
 * most words first, or { error } when a doc is outside git or over the work limit. With `emails`,
 * one name with two emails is two authors, each row with its email; without, the email is left out.
 */
export function authorsOf(files, { emails = false } = {}) {
  if (files.length > MAX_AUTHOR_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_AUTHOR_DOCS} at once: give a smaller folder`);
  const people = new Map();
  const docs = [];
  for (const file of files) {
    const dir = path.dirname(path.resolve(file));
    if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') return { error: `${shown(file)}: not in a git repository, so it has no history` };
    const rows = commits(file, dir) ?? [];
    if (rows.length > MAX_AUTHOR_COMMITS) return { error: `${shown(file)}: ${rows.length} commits, more than ${MAX_AUTHOR_COMMITS} read for one doc: give fewer docs` };
    const versions = [];
    for (const row of rows) {
      const bytes = blobAt(row, dir);
      if (bytes !== null && bytes.length > MAX_DOC_BYTES) return { error: `${shown(file)} at ${row.short}: over 32 MiB, not read` };
      versions.push({ commit: row, doc: bytes === null ? null : docFrom(bytes) });
    }
    const blamed = blameVersions(versions);
    if (!blamed) continue; // never committed as a doc: no one wrote it yet
    const here = new Map();
    for (const { block, commit } of blamed.rows) {
      const key = emails ? `${commit.author}\n${commit.email}` : commit.author;
      const person = people.get(key) ?? { key, author: commit.author, ...(emails ? { email: commit.email } : {}), words: 0, blocks: 0, in: new Map() };
      people.set(key, person);
      const words = wordsOf(block);
      person.words += words;
      person.blocks += 1;
      person.in.set(file, (person.in.get(file) ?? 0) + words);
      here.set(key, { key, person, words: (here.get(key)?.words ?? 0) + words });
    }
    const top = [...here.values()].sort(most)[0];
    const total = [...here.values()].reduce((n, h) => n + h.words, 0);
    docs.push({ file, author: top?.person.author ?? null, ...(emails ? { email: top?.person.email ?? null } : {}), words: top?.words ?? 0, total });
  }
  const authors = [...people.values()].sort((a, b) => most(a, b) || b.blocks - a.blocks).map(({ key, in: where, ...row }) => ({
    ...row,
    docs: [...where].map(([file, words]) => ({ file, words })).sort((a, b) => b.words - a.words || byName(a.file, b.file)),
  }));
  return { authors, docs };
}

const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const named = (r) => (r.email === undefined ? shown(r.author) : `${shown(r.author)} <${shown(r.email)}>`);

/** The text: one line per author, most words first, with the three docs they hold most of; with `byDoc`, one line per doc after. */
export function authorLines({ authors, docs }, byDoc) {
  const head = authors.length ? '' : 'no committed block to count\n';
  const line = (a) => {
    const where = a.docs.slice(0, 3).map((d) => `${shown(d.file)} (${counted(d.words, 'word')})`);
    const more = a.docs.length > 3 ? `, ${a.docs.length - 3} more` : '';
    return `${named(a)}: ${counted(a.words, 'word')}, ${counted(a.blocks, 'block')}, most in ${where.join(', ')}${more}\n`;
  };
  const docLine = (d) => `${shown(d.file)}: ${d.author === null ? 'no blocks' : `${named(d)}, ${d.words} of ${counted(d.total, 'word')}`}\n`;
  return head + authors.map(line).join('') + (byDoc ? `\n${docs.map(docLine).join('')}` : '');
}
