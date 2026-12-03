// SPDX-License-Identifier: Apache-2.0
// `portable-doc index`: a folder's heading sections as one search index file, for a static site to load
// with @portable-doc/cli/search-reader and rank as `portable-doc search` does.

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

/** The largest index written, in bytes: past it a page would load too much to search. */
export const MAX_INDEX_BYTES = 20 * 1000 * 1000;

export const order = 7.62;
export const synopsis = '<folder>';
export const summary = 'write the heading sections of a folder of docs as one search index a static site loads';
export const usage = `Usage: portable-doc index <folder> [-o out] [--base-url <url>] [--ext .html]

Writes the sections portable-doc search ranks, for every .json doc and .md or .markdown note
under the folder, as one compact versioned JSON file: each doc's path under the folder, and
each section's heading, #anchor, block path, word weights and block text, words folded as
search folds them. A page loads it with readIndex from @portable-doc/cli/search-reader, which
imports no node: module, and gets the same ranking and snippets search gives.
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --base-url <url>   give each doc a page address: its path under this http or https address
  --ext <e>          what replaces .json, .md or .markdown in that address: .html (the default), another .ext or /
At most ${MAX_DOCS} docs, each at most 32 MiB; an index over 20 MB is not written.
Exit: 0 written, 2 usage error, unreadable file, bad JSON, a file that is not a doc, too many
or too large docs, an index over 20 MB, or an output that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--base-url': 'baseUrl=', '--ext': 'ext=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The page address of `rel` (a /-separated doc path) under `root`, its extension replaced by `ext`. */
function pageOf(rel, root, ext) {
  const href = rel.replace(/\.(json|md|markdown)$/i, ext === '/' ? '/' : ext);
  return new URL(href.split('/').map(encodeURIComponent).join('/'), root).href;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`${shown(files[0])} is not a folder; index reads a folder of docs`);
  const folder = files[0];
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (opts.baseUrl !== undefined && !root) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  const list = docsAndNotes(folder).filter((file) => output === null || !sameFile(file, output));
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} docs under ${shown(folder)}, more than ${MAX_DOCS}; index a smaller folder`);
  const docs = [];
  const sections = [];
  let failed = false;
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) {
      failed = true;
      io.stderr(`${shown(file)}: over 32 MiB, too large to index\n`);
      continue;
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const rel = path.relative(folder, file).split(path.sep).join('/');
    const d = docs.push(root ? { path: rel, url: pageOf(rel, root, ext) } : { path: rel }) - 1;
    for (const e of entriesOf(rel, Array.isArray(input.doc) ? input.doc : isMap(input.doc) ? input.doc.blocks : [])) {
      const { heading, anchor, path: at, blocks } = e.section;
      sections.push({ d, h: heading, a: anchor, p: at, t: Object.fromEntries(e.tf), b: blocks.map((b) => [b.path, b.text]) });
    }
  }
  if (failed) return 2;
  const out = `${JSON.stringify({ format: INDEX_FORMAT, version: INDEX_VERSION, docs, sections })}\n`;
  const bytes = Buffer.byteLength(out, 'utf8');
  if (bytes > MAX_INDEX_BYTES) return io.stderr(`the index is ${(bytes / 1e6).toFixed(1)} MB, over 20 MB; index a smaller folder\n`), 2;
  if (output === null) return io.stdout(out), 0;
  try {
    fs.writeFileSync(output, out);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: ${sections.length} ${sections.length === 1 ? 'section' : 'sections'} of ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'}\n`);
  return 0;
}

export const readme = `## Index

\`\`\`console
$ npx portable-doc index docs -o search.json --base-url https://example.org/docs/
search.json: 4 sections of 2 docs
\`\`\`

A static site built from a folder of docs gets the search \`portable-doc
search\` gives, with no server. \`index\` writes the sections search ranks, for
every \`.json\` doc and \`.md\` or \`.markdown\` note under the folder, as one
compact JSON file: each doc's path under the folder, and each section's
heading, \`#anchor\`, block path, word weights and block text, folded and with
the same stop words as search. The page loads it with \`readIndex\` from
\`@portable-doc/cli/search-reader\`, which imports no \`node:\` module:

\`\`\`js
import { readIndex } from '@portable-doc/cli/search-reader';
const index = readIndex(await (await fetch('/search.json')).json());
index.search('install windows', { limit: 5 }); // [{ file, anchor, heading, path, score, snippet, blocks, url }]
\`\`\`

The rows rank and read as \`search --json\` prints them, \`file\` the path under
the folder. \`--base-url\` gives each doc a page address, its path under that
address with \`.json\`, \`.md\` or \`.markdown\` replaced by \`--ext\` (\`.html\`
by default, or \`/\` for folder-style addresses); each row then has a \`url\`,
the page at its \`#anchor\`. \`-o\` writes a file instead of stdout, and is not
read as a doc when it sits in the folder. At most 10000 docs, each at most 32
MiB; an index over 20 MB is not written. Exit 0 written, 2 for an unreadable
file, bad JSON, a file that is not a doc or a limit passed, and nothing is written.`;
