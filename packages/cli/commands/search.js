// SPDX-License-Identifier: Apache-2.0
// `portable-doc search`: the heading sections of a folder of docs that best answer a few words, ranked by BM25.

import fs from 'node:fs';
import { docsAndNotes, isFolder } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { readConfig } from '../config.js';
import { indexFile } from '../index-file.js';
import { loadDoc } from '../load-doc.js';
import { createIndex, queryWords } from '../search-index.js';
import { searchFile } from '../search-reader.js';
import { UsageError, jsonText, number, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { isCurrent, stampOf } from './index.js';

export const order = 7.61;
export const synopsis = '<words> <file or folder...>';
export const summary = 'rank the heading sections of docs by how well they answer the words, with a snippet and #anchor';
export const usage = `Usage: portable-doc search <words> <file | folder...> [--limit N] [--json] [--index <f> [--update-index]]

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
  --index <f>       answer from the file portable-doc index wrote for the same files (the index key of
                    portable-doc.json gives it too) while it is current: each doc's size and time, or
                    else its bytes, as stamped there. Stale, missing or not an index: every doc is read
  --update-index    rewrite that file when it is stale, as index writes it, keeping its page addresses
${PICK_USAGE}
Exit: 0 found, 1 nothing found, 2 usage error, unreadable file, bad JSON, a file that is not a doc
or an index that cannot be rewritten.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--limit': 'limit=', '--index': 'index=', '--update-index': 'updateIndex' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const target = (r) => (r.anchor === null ? r.file : `${r.file}#${r.anchor}`);
const line = (r) => `${shown(target(r))}  ${r.score.toFixed(2)}  ${r.heading === null ? '(before the first heading)' : shown(r.heading)}${r.snippet === '' ? '' : `  ${shown(r.snippet)}`}\n`;

export async function run(args, io) {
  const { files: all, opts } = parseArgs(flags, args);
  const [words, ...files] = all;
  if (words === undefined || words.trim() === '') throw new UsageError('give the words to search for');
  if (!queryWords(words).length) throw new UsageError(`"${shown(words)}" holds only common words such as "the" or "og"; give a word to rank by`);
  if (!files.length) throw new UsageError('give a file or folder to search');
  if (files.includes('-')) throw new UsageError('search reads files and folders, not stdin');
  const limit = number('--limit', opts.limit, { fallback: 10 });
  const saved = opts.index ?? readConfig()?.index ?? null;
  if (opts.updateIndex && saved === null) throw new UsageError('--update-index rewrites the --index file; give --index <file>');
  // The index file kept inside the folder is not a doc, as index leaves it out.
  const docs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f])).filter((f) => saved === null || !sameFile(f, saved));
  const prebuilt = saved === null ? null : readIndex(saved);
  if (prebuilt !== null && isCurrent(prebuilt, docs)) return answer(searchFile(prebuilt, words, { limit }).map(({ url, ...row }) => row), opts, io, false);
  const index = createIndex();
  const stamps = [];
  let failed = false;
  for (const file of docs) {
    if (opts.updateIndex) {
      try {
        stamps.push(stampOf(file));
      } catch {}
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    index.add(input.name, Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
  }
  if (opts.updateIndex && !failed) {
    const urls = new Map((Array.isArray(prebuilt?.docs) ? prebuilt.docs : []).filter((d) => typeof d?.url === 'string').map((d) => [d.file, d.url]));
    try {
      fs.writeFileSync(saved, `${JSON.stringify(indexFile(index, urls, stamps))}\n`);
      io.stderr(`${shown(saved)}: stale, rewritten\n`);
    } catch (error) {
      io.stderr(`${shown(saved)}: cannot write: ${writeWords(error)}\n`);
      failed = true;
    }
  }
  return answer(index.search(words, { limit }), opts, io, failed);
}

/** The index file at `file` parsed, or null when it cannot be read or is not JSON: then it is stale. */
function readIndex(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function answer(rows, opts, io, failed) {
  io.stdout(opts.json ? jsonText(rows) : rows.map(line).join(''));
  return failed ? 2 : rows.length ? 0 : 1;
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
paths of the section's blocks that hold a word.

\`--index search.json\` answers from the file \`portable-doc index\` wrote for the
same files, named as search is given them, so a large folder answers at once:
while every doc keeps the size and time stamped there, or else the same bytes,
no doc is read, and the ranking and snippets are those a fresh build gives. When
a doc was added, removed or edited since, every doc is read as without it, and
\`--update-index\` rewrites the file, keeping each doc's page address. The
\`index\` key of \`portable-doc.json\` gives the file too. Exit 0 when a section
holds a word, 1 when none does, 2 for an unreadable file, bad JSON, a file that
is not a doc or an index that cannot be rewritten.`;
