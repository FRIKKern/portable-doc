// SPDX-License-Identifier: Apache-2.0
// `portable-doc index`: a folder's search index as one JSON file, for a static site to rank in the page.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { entriesOf } from '../search-index.js';
import { INDEX_FORMAT, INDEX_VERSION } from '../search-reader.js';
import { UsageError, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { EXT, feedRoot } from './feed.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.611;
export const synopsis = '<folder> -o <search.json>';
export const summary = 'write a folder\'s search index as one JSON file a static site loads and ranks as search does';
export const MAX_INDEX_BYTES = 20_000_000;
export const usage = `Usage: portable-doc index <folder> [-o out] [--base-url <url>] [--ext .html]

Writes what search ranks a folder by as one JSON file a static site loads: each heading section of
each .json doc and .md or .markdown note under the folder, with its file, heading, #anchor, block
paths and text, and its words (folded, common words left out) with their weights. In the page,
readIndex from @portable-doc/cli/search-reader answers a query on it with the same ranking and
snippets search gives on the folder. At most ${MAX_DOCS.toLocaleString('en')} docs, each at most 32 MiB; an index over 20 MB is not written.
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --base-url <url>   the http or https address the pages live under: each doc gets a page address,
                     its path under the folder with its extension replaced by --ext
  --ext <e>          what replaces .json, .md or .markdown in a page address: .html (the default), another .ext or /
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc, a doc over 32 MiB, too many
docs, an index over 20 MB or an output that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--base-url': 'baseUrl=', '--ext': 'ext=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function options(files, opts) {
  if (files.includes('-')) throw new UsageError('index reads a folder, not stdin');
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (!isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder; index reads a folder of docs`);
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (root === null && opts.baseUrl !== undefined) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  if (opts.ext !== undefined && root === null) throw new UsageError('--ext shapes page addresses; give --base-url too');
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  return { folder: files[0], root, ext };
}

/** The page address of the doc at `rel` (its /-separated path under the folder). */
function pageOf(rel, root, ext) {
  const href = ext === '/' ? `${rel.replace(/\.(?:json|md|markdown)$/i, '')}/` : rel.replace(/\.(?:json|md|markdown)$/i, ext);
  return new URL(href.split('/').map(encodeURIComponent).join('/'), root).href;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const { folder, root, ext } = options(files, opts);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  // The index written last time (-o docs/search.json) is not a doc; read it as one and the next run fails.
  const list = docsAndNotes(folder).filter((file) => output === null || !sameFile(file, output));
  if (list.length > MAX_DOCS) return io.stderr(`${shown(folder)}: ${list.length} docs, over the ${MAX_DOCS.toLocaleString('en')} index reads; index a smaller folder\n`), 2;
  const docs = [];
  const sections = [];
  let failed = false;
  for (const file of list) {
    if (fs.statSync(file, { throwIfNoEntry: false })?.size > MAX_DOC_BYTES) {
      failed = true;
      io.stderr(`${shown(file)}: over 32 MiB, not read\n`);
      continue;
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const entries = entriesOf(input.name, Array.isArray(input.doc) ? input.doc : isMap(input.doc) ? input.doc.blocks : []);
    if (!entries.length) continue;
    const at = docs.push(root === null ? { file: input.name } : { file: input.name, url: pageOf(path.relative(folder, file).split(path.sep).join('/'), root, ext) }) - 1;
    for (const { section: s, tf } of entries) sections.push([at, s.heading, s.anchor, s.path, s.blocks.map((b) => [b.path, b.text]), Object.fromEntries(tf)]);
  }
  if (failed) return 2;
  const out = `${JSON.stringify({ format: INDEX_FORMAT, version: INDEX_VERSION, docs, sections })}\n`;
  const bytes = Buffer.byteLength(out);
  if (bytes > MAX_INDEX_BYTES) return io.stderr(`${shown(folder)}: the index would be ${(bytes / 1e6).toFixed(1)} MB, over 20 MB; index a smaller folder\n`), 2;
  if (output === null) return io.stdout(out), 0;
  try {
    fs.writeFileSync(output, out);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: ${sections.length} ${sections.length === 1 ? 'section' : 'sections'} from ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'}\n`);
  return 0;
}

export const readme = `## Index

\`\`\`console
$ npx portable-doc index docs -o search.json --base-url https://example.org/docs/
search.json: 42 sections from 9 docs
\`\`\`

A static docs site gets the search \`portable-doc search\` gives, with no
server. \`index\` writes each heading section of every doc and note under the
folder as one compact JSON file: its file, heading, \`#anchor\`, block paths and
text, and its words with their weights, folded and with common words left out
as search does. The page loads it with \`readIndex\` from
\`@portable-doc/cli/search-reader\`, which imports nothing from Node, and
\`readIndex(data).search('install windows')\` gives the rows \`search --json\`
gives on the folder, in the same order with the same snippets. \`--base-url\`
adds each row's page address, the doc's path with its extension replaced by
\`--ext\` (\`.html\` by default, or \`/\`) and the \`#anchor\`. \`-o\` writes a
file, left out of the docs when it sits in the folder. At most 10,000 docs, each
at most 32 MiB; an unreadable doc, bad JSON or an index over 20 MB exits 2 and
writes nothing.`;
