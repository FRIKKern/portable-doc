// SPDX-License-Identifier: Apache-2.0
// `portable-doc search`: the heading sections of a folder of docs that best answer a few words, ranked by BM25.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { createIndex, queryWords } from '../search-index.js';
import { INDEX_FORMAT, INDEX_VERSION, searchFile } from '../search-reader.js';
import { UsageError, inputName, jsonText, number, parseArgs, sameFile } from '../shared.js';
import { shown } from '../words.js';
import { indexFile, stampOf, writeIndex } from './index.js';

export const order = 7.61;
export const synopsis = '<words> <file or folder...>';
export const summary = 'rank the heading sections of docs by how well they answer the words, with a snippet and #anchor';
export const usage = `Usage: portable-doc search <words> <file | folder...> [--limit N] [--json]
         [--index <file> [--update-index]]

Splits each doc into its heading sections and ranks them by BM25 over their words: a word
in the heading counts three times, case and accents fold (cafe finds Café, ø reads as o),
and common English and Norwegian words such as "how", "the" and "og" are left out.
Prints the best sections first, one line each: file#anchor, score, heading and a snippet
with the matched words as **word**. Blocks before a doc's first heading make a section of
their own, shown as the file alone. A folder stands for every .json doc and .md or .markdown note under it.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --limit N  print at most N sections (default 10)
  --json     print a JSON list of { file, anchor, heading, path, score, snippet, blocks }:
             path the heading's block path, blocks the paths of the blocks that hold a word
  --index <file>  answer from this file, written by portable-doc index for the same files or folders,
             while it is current: each doc's size and modified time as stored, or else its SHA-256;
             when it is not, search reads the docs (portable-doc.json's index is the default)
  --update-index  when the index file is missing or not current, write it anew from the docs read
Exit: 0 found, 1 nothing found, 2 usage error, unreadable file, bad JSON, a file that is not a doc
or an index file --update-index cannot write.`;

export const flags = { '--json': 'json', '--limit': 'limit=', '--index': 'index=', '--update-index': 'updateIndex' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const target = (r) => (r.anchor === null ? r.file : `${r.file}#${r.anchor}`);
/** The index file at `file`, parsed, or null when it is missing, unreadable or not an index with each doc's stamp. */
function readIndex(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value?.format === INDEX_FORMAT && value.version === INDEX_VERSION && Array.isArray(value.sources) ? value : null;
  } catch {
    return null;
  }
}

/** True when `stored` holds exactly `files`, in order, each unchanged: same size and modified time, or else the same SHA-256. */
function current(stored, files, io) {
  if (stored.sources.length !== files.length) return false;
  return files.every((file, i) => {
    const source = stored.sources[i];
    if (source?.file !== inputName(file, io)) return false;
    try {
      const { size, mtimeMs } = fs.statSync(file);
      return size === source.size && (mtimeMs === source.mtime || stampOf(file).hash === source.hash);
    } catch {
      return false;
    }
  });
}

const line = (r) => `${shown(target(r))}  ${r.score.toFixed(2)}  ${r.heading === null ? '(before the first heading)' : shown(r.heading)}${r.snippet === '' ? '' : `  ${shown(r.snippet)}`}\n`;

export async function run(args, io) {
  const { files: all, opts } = parseArgs(flags, args);
  const [words, ...files] = all;
  if (words === undefined || words.trim() === '') throw new UsageError('give the words to search for');
  if (!queryWords(words).length) throw new UsageError(`"${shown(words)}" holds only common words such as "the" or "og"; give a word to rank by`);
  if (!files.length) throw new UsageError('give a file or folder to search');
  if (files.includes('-')) throw new UsageError('search reads files and folders, not stdin');
  const limit = number('--limit', opts.limit, { fallback: 10 });
  if (opts.index === '') throw new UsageError('--index takes the index file portable-doc index wrote');
  const config = opts.index === undefined ? readConfig() : null;
  const indexPath = opts.index ?? (config?.index ? path.join(config.dir, config.index) : null);
  if (opts.updateIndex && indexPath === null) throw new UsageError('--update-index needs --index <file>, or an index in portable-doc.json');
  const print = (rows, failed) => (io.stdout(opts.json ? jsonText(rows) : rows.map(line).join('')), failed ? 2 : rows.length ? 0 : 1);
  // The index file, when it sits in a folder searched, is not a doc.
  const list = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f])).filter((f) => indexPath === null || !sameFile(f, indexPath));
  const stored = indexPath === null ? null : readIndex(indexPath);
  // Ranked from the file exactly as from the docs; only each doc's page address is the file's own.
  if (stored !== null && current(stored, list, io)) return print(searchFile(stored, words, { limit }).map(({ url, ...row }) => row), false);
  const index = createIndex();
  const sources = [];
  let failed = false;
  for (const file of list) {
    let stamp = null;
    if (opts.updateIndex) {
      try {
        stamp = stampOf(file);
      } catch {} // unreadable: loadDoc says so
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    index.add(input.name, Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
    sources.push({ file: input.name, ...stamp });
  }
  if (indexPath !== null && !opts.updateIndex) io.stderr(`${shown(indexPath)}: ${stored === null ? 'missing or not an index file' : 'not current'}, so the docs were read; --update-index writes it anew\n`);
  if (opts.updateIndex && !failed) {
    // Each doc keeps the page address the file gave it; portable-doc index --base-url gives new ones.
    const urls = new Map((stored?.docs ?? []).filter((d) => typeof d?.url === 'string').map((d) => [d.file, d.url]));
    if (!writeIndex(indexPath, indexFile(index, urls, sources), io)) failed = true;
  }
  return print(index.search(words, { limit }), failed);
}

export const readme = `## Search

\`\`\`console
$ npx portable-doc search "install cli" docs
docs/start.json#install  2.53  Install  Run npm **install** portable-doc to add the **CLI** to your project.
docs/faq.json#upgrading  1.96  Upgrading  When a newer release is out, **install** it again from the **CLI**.
\`\`\`

The sections that best answer a few words, across a folder of docs: each doc is
split at its headings, nested ones too, and each section is ranked by BM25 over
its words. A word in the heading counts three times; case and accents fold, so
\`cafe\` finds \`Café\` and \`ø\` reads as \`o\`; common English and Norwegian
words such as \`how\`, \`the\` and \`og\` are left out. Each line is the
file and the section's \`#anchor\`, as \`render --heading-ids\` writes it, the
score, the heading and a one-line snippet with the matched words as
\`**word**\`. Blocks before a doc's first heading make a section of their own,
shown as the file alone. \`find\` lists every block that holds the exact words in
file order; \`search\` puts the best sections first. \`--limit 3\` prints at most
three (default 10). \`--json\` prints a list of \`{ file, anchor, heading, path,
score, snippet, blocks }\`: \`path\` the heading's block path and \`blocks\` the
paths of the section's blocks that hold a word. \`--index search.json\`
answers from the file \`portable-doc index\` wrote for the same files or
folders, with no doc read, while it is current: each doc there with the size
and modified time stored, or else the same SHA-256. The results are the ones the
docs give. When the file is missing or not current, search reads the docs, says
so on stderr, and with \`--update-index\` writes the file anew. The \`index\`
key of \`portable-doc.json\` names the file when \`--index\` does not. Exit 0
when a section holds a word, 1 when none does, 2 for an unreadable file, bad
JSON, a file that is not a doc or an index file that cannot be written.`;
