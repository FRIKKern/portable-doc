// SPDX-License-Identifier: Apache-2.0
// `portable-doc index`: the sections search ranks, of a folder of docs, as one JSON file a static site loads
// with @portable-doc/cli/search-reader to rank them as search does, with no server.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { createIndex } from '../search-index.js';
import { INDEX_FORMAT, INDEX_VERSION } from '../search-reader.js';
import { UsageError, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { EXT, feedRoot } from './feed.js';

/** The most docs one index takes, and the most bytes it may be. */
export const MAX_DOCS = 10_000;
export const MAX_BYTES = 20 * 1024 * 1024;

export const order = 7.615;
export const synopsis = '<file or folder...> [-o search.json]';
export const summary = 'write the sections search ranks as one JSON file, for a static site to search with no server';
export const usage = `Usage: portable-doc index <file | folder...> [-o search.json] [--base-url <url>] [--ext .html]

Writes the heading sections search ranks, of every .json doc and .md or .markdown note under
each folder, as one compact JSON file: each doc's path under its folder, each section's
heading, #anchor, block paths and text, and its folded words with their weights. A page
loads it with @portable-doc/cli/search-reader, which a browser loads as it is:
readIndex(json).search(words) gives the rows search gives as JSON on the same docs, in the
same order with the same snippets. At most 10,000 docs; an index over 20 MB is not written.
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --base-url <url>   the http or https address the pages live under: each doc gets a url, its
                     path there with .json, .md or .markdown replaced by --ext
  --ext <e>          with --base-url: .html (the default), another .ext or /
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc, cannot write or an index over 20 MB.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--base-url': 'baseUrl=', '--ext': 'ext=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const slashed = (file) => file.split(path.sep).join('/');

/** The page address of the doc at `rel` under `root` (from feedRoot), its ending replaced by `ext`. */
export function pageUrl(rel, root, ext) {
  const href = rel.replace(/\.(?:json|md|markdown)$/i, ext === '/' ? '' : ext) + (ext === '/' ? '/' : '');
  return new URL(href.split('/').map(encodeURIComponent).join('/'), root).href;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder of docs to index');
  if (files.includes('-')) throw new UsageError('index reads files and folders, not stdin');
  let root = null;
  if (opts.baseUrl !== undefined) {
    root = feedRoot(opts.baseUrl);
    if (!root) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  }
  if (opts.ext !== undefined && root === null) throw new UsageError('--ext is for --base-url');
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  // [file, its path in the index]: under its folder for a folder, as given for a file.
  const inputs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f).map((file) => [file, slashed(path.relative(f, file))]) : [[f, slashed(f)]]));
  const todo = inputs.filter(([file]) => output === null || !sameFile(file, output));
  if (todo.length > MAX_DOCS) throw new UsageError(`index takes at most 10,000 docs, not ${todo.length}`);
  const index = createIndex();
  const docs = [];
  let failed = false;
  for (const [file, rel] of todo) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    index.add(docs.length, Array.isArray(input.doc) ? input.doc : isMap(input.doc) ? input.doc.blocks : []);
    docs.push(root === null ? { path: rel } : { path: rel, url: pageUrl(rel, root, ext) });
  }
  if (failed) return 2;
  const sections = index.entries().map(({ file, section: s, tf }) => ({ d: file, h: s.heading, a: s.anchor, p: s.path, b: s.blocks.map((b) => [b.path, b.text]), t: Object.fromEntries(tf) }));
  const text = `${JSON.stringify({ format: INDEX_FORMAT, version: INDEX_VERSION, docs, sections })}\n`;
  const bytes = Buffer.byteLength(text);
  if (bytes > MAX_BYTES) return io.stderr(`the index would be ${(bytes / 1024 / 1024).toFixed(1)} MB, over the 20 MB a page should load; index fewer docs\n`), 2;
  if (output === null) return io.stdout(text), 0;
  try {
    fs.writeFileSync(output, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: ${sections.length} ${sections.length === 1 ? 'section' : 'sections'} from ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'}\n`);
  return 0;
}

export const readme = `## Index

\`\`\`console
$ npx portable-doc index content -o search.json --base-url https://example.org/docs/
search.json: 4 sections from 2 docs
\`\`\`

The sections \`search\` ranks, of every \`.json\` doc and \`.md\` or
\`.markdown\` note under a folder, written as one compact JSON file a static
site loads, so its pages can search with no server. Each doc is listed with its
path under the folder; each section with its heading, \`#anchor\`, block paths
and text, and its folded words with their weights. \`--base-url\` gives each
doc a \`url\`: its path under that address, \`.json\`, \`.md\` or \`.markdown\`
replaced by \`--ext\` (\`.html\` by default, another extension, or \`/\` for
folder-style addresses). Without \`-o\` the index goes to stdout; an \`-o\` file
inside the folder is not read as a doc. A page reads it with
\`@portable-doc/cli/search-reader\`, which needs no node: module, so a browser loads it
as it is:

\`\`\`js
import { readIndex } from '@portable-doc/cli/search-reader';
const index = readIndex(await (await fetch('/search.json')).text());
index.search('install windows', { limit: 5 }); // [{ file, url, heading, anchor, path, score, snippet, blocks }]
\`\`\`

The rows are those \`search --json\` gives on the same docs, in the same order
with the same snippets, each with its doc's \`url\` when the index has them;
link a row as \`url\` and \`#anchor\`. The file's \`format\` is
\`portable-doc-search\` and its \`version\` 1; the reader refuses any other. At
most 10,000 docs; an index over 20 MB is not written. Exit 0 written, 2 for a
usage error, an unreadable file, bad JSON, a file that is not a doc, a file that
cannot be written or an index over 20 MB.`;
