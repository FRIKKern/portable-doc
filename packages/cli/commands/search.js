// SPDX-License-Identifier: Apache-2.0
// `portable-doc search`: the heading sections of a folder of docs that best answer a few words, ranked by BM25.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { findConfigs, readConfig, readConfigSources } from '../config.js';
import { indexFile } from '../index-file.js';
import { loadDoc } from '../load-doc.js';
import { createIndex, queryWords } from '../search-index.js';
import { searchFile } from '../search-reader.js';
import { fileStamp, sameFiles, serveSearch } from '../search-serve.js';
import { UsageError, jsonText, number, parseArgs, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { isCurrent, stampOf } from './index.js';

export const order = 7.61;
export const synopsis = '<words> <file or folder...>';
export const summary = 'rank the heading sections of docs by how well they answer the words, with a snippet and #anchor';
export const usage = `Usage: portable-doc search <words> <file | folder...> [--limit N] [--json] [--index <f> [--update-index]]
                             [--serve [--port n]]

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
  --serve    take one folder and no words: build its index once (from --index while current), print
             its address and answer GET /search?q=<words>&n=<limit> with the JSON list --json prints
             (q at most 500 characters, n 1 to 100, default 10) and GET /health with { docs, built },
             rebuilding as a doc is saved. Listens on 127.0.0.1 only, refuses a Host header that is
             not 127.0.0.1 or localhost (403) and sends no CORS headers. Runs until Ctrl-C
  --port n   the port to listen on (default 0, a free one)
${PICK_USAGE}
Exit: 0 found (with --serve: stopped by Ctrl-C), 1 nothing found, 2 usage error, unreadable file,
bad JSON, a file that is not a doc, an index that cannot be rewritten or, with --serve, a port or
folder it cannot use.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--limit': 'limit=', '--index': 'index=', '--update-index': 'updateIndex', '--serve': 'serve', '--port': 'port=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const target = (r) => (r.anchor === null ? r.file : `${r.file}#${r.anchor}`);
const line = (r) => `${shown(target(r))}  ${r.score.toFixed(2)}  ${r.heading === null ? '(before the first heading)' : shown(r.heading)}${r.snippet === '' ? '' : `  ${shown(r.snippet)}`}\n`;

export async function run(args, io) {
  const { files: all, opts } = parseArgs(flags, args);
  if (opts.serve) return serve(all, opts, io);
  if (opts.port !== undefined) throw new UsageError('--port goes with --serve');
  const [words, ...files] = all;
  if (words === undefined || words.trim() === '') throw new UsageError('give the words to search for');
  if (!queryWords(words).length) throw new UsageError(`"${shown(words)}" holds only common words such as "the" or "og"; give a word to rank by`);
  if (!files.length) throw new UsageError('give a file or folder to search');
  if (files.includes('-')) throw new UsageError('search reads files and folders, not stdin');
  const limit = number('--limit', opts.limit, { fallback: 10 });
  const saved = opts.index ?? readConfig()?.index ?? null;
  if (opts.updateIndex && saved === null) throw new UsageError('--update-index rewrites the --index file; give --index <file>');
  const docs = docsOf(files, saved);
  const prebuilt = saved === null ? null : readIndex(saved);
  if (prebuilt !== null && isCurrent(prebuilt, docs)) return answer(searchFile(prebuilt, words, { limit }).map(({ url, ...row }) => row), opts, io, false);
  const stamps = opts.updateIndex ? [] : null;
  const { index, failed: unread } = await indexDocs(docs, io, stamps);
  let failed = unread;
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

// The index file kept inside the folder is not a doc, as index leaves it out.
const docsOf = (files, saved) => files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f])).filter((f) => saved === null || !sameFile(f, saved));

/** Each doc read into a new index, each that cannot be read named on stderr; `stamps`, when given, gets each doc's stamp. */
async function indexDocs(docs, io, stamps = null) {
  const index = createIndex();
  let failed = false;
  let added = 0;
  for (const file of docs) {
    if (stamps) {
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
    added++;
  }
  return { index, failed, added };
}

// Discover added and removed layers on each scan. Only read config and its dependencies on a change.
function configReader(from) {
  let config;
  let layers;
  let dependencies = new Map();
  return () => {
    const next = new Map(findConfigs(from).map((file) => [file, fileStamp(file)]));
    if (layers && sameFiles(layers, next) && [...dependencies].every(([file, stamp]) => fileStamp(file) === stamp)) return config;
    const inputs = new Map();
    config = readConfigSources(from, {
      onRead(file) {
        if (!next.has(file) && !inputs.has(file)) inputs.set(file, fileStamp(file));
      },
    })?.config ?? null;
    layers = next;
    dependencies = inputs;
    return config;
  };
}

/** --serve: one folder's search over HTTP until Ctrl-C, built as search builds it and again as a doc is saved. */
async function serve(args, opts, io) {
  const port = number('--port', opts.port, { min: 0, max: 65535, fallback: 0 });
  for (const [flag, given] of [['--json', opts.json], ['--limit', opts.limit !== undefined], ['--update-index', opts.updateIndex]]) {
    if (given) throw new UsageError(`${flag} does not go with --serve: it answers JSON, each query gives its own n and the index file is only read`);
  }
  if (args.length !== 1 || args[0] === '-' || !isFolder(args[0])) throw new UsageError('--serve takes one folder and no words: each query brings its own');
  const folder = args[0];
  const root = fs.realpathSync(folder);
  const readSettings = configReader(process.cwd());
  // A doc whose real path leaves the folder (a symlink out) is not read.
  const inside = (file) => {
    try {
      return fs.realpathSync(file).startsWith(root + path.sep);
    } catch {
      return false;
    }
  };
  const inputs = () => {
    const config = readSettings();
    const saved = opts.index ?? config?.index ?? null;
    const files = docsAndNotes(folder, config, undefined, { allowEmpty: true, sort: false })
      .filter((file) => inside(file) && (saved === null || !sameFile(file, saved)));
    return { files, saved };
  };
  let verified;
  const build = async (docs, snapshot) => {
    const { saved, indexStamp } = snapshot;
    verified ??= snapshot;
    // Keep comparing with the last verified snapshot even after falling back to a fresh build.
    const needsHash = (file) => saved !== verified.saved || indexStamp !== verified.indexStamp || snapshot.docs.get(file) !== verified.docs.get(file);
    const prebuilt = saved === null ? null : readIndex(saved);
    if (prebuilt !== null && isCurrent(prebuilt, docs, needsHash)) {
      verified = snapshot;
      return { docs: docs.length, rank: (q, n) => searchFile(prebuilt, q, { limit: n }).map(({ url, ...row }) => row) };
    }
    const { index, added } = await indexDocs(docs, io);
    return { docs: added, rank: (q, n) => index.search(q, { limit: n }) };
  };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    return await serveSearch(folder, { port, inputs, build, io, stopped });
  } catch (error) {
    if (error.listen) return io.stderr(`portable-doc search: cannot listen on 127.0.0.1:${port}: ${error.message}\n`), 2;
    if (error.watch) return io.stderr(`portable-doc search: cannot watch ${shown(folder)} for changes: ${readWords(error.cause)}\n`), 2;
    throw error;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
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
is not a doc or an index that cannot be rewritten.

\`--serve\` keeps one folder's search open on \`127.0.0.1\` for an editor plugin, a
script or a local docs site: it builds the index once, prints its address (\`--port\`
picks the port; the default 0 takes a free one) and answers \`GET /search?q=<words>&n=<limit>\`
with the list \`--json\` prints, and \`GET /health\` with \`{ docs, built }\`. Saves rebuild
the index, and a check every two seconds catches changes missed by the file watcher.
It answers only a Host header of \`127.0.0.1\` or \`localhost\` (403 otherwise, so a page
that points its own name at this machine gets nothing), sends no CORS headers, refuses
a \`q\` over 500 characters or an \`n\` over 100, gives each request 2 seconds and reads
no doc outside the folder. Ctrl-C stops it.`;
