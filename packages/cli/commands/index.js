// SPDX-License-Identifier: Apache-2.0
// `portable-doc index`: the search index of a folder of docs as one JSON file, for a static site to rank sections as search does.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { createIndex } from '../search-index.js';
import { INDEX_FORMAT, INDEX_VERSION } from '../search-reader.js';
import { UsageError, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { EXT, feedRoot } from './feed.js';

export const MAX_DOCS = 10_000;
export const MAX_INDEX_BYTES = 20 * 1024 * 1024;

export const order = 7.615;
export const synopsis = '<file or folder...>';
export const summary = 'write the search index of a folder as one JSON file a static site loads, ranked as search ranks';
export const usage = `Usage: portable-doc index <file | folder...> [-o out] [--base-url <url>] [--ext .html]

Builds the index search builds, each doc split into its heading sections with words folded and
common words left out as search does, and writes it as one compact JSON file: each doc's path,
each section's heading, #anchor, block paths and texts, and each word with the sections that
hold it and its weight there (a heading word counts three times), and each doc's size, modified
time and SHA-256, so search --index knows the file is current. The browser-safe reader
@portable-doc/cli/search-reader answers a query on the file with search's ranking and snippets.
A folder stands for every .json doc and .md or .markdown note under it. At most 10,000 docs.
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --base-url <url>   give each doc a page address: its path under the folder, under this http or https address
  --ext <e>          what replaces .json, .md or .markdown in each address: .html (the default), another .ext or /
Exit: 0 written, 2 usage error, unreadable file, bad JSON, a file that is not a doc, over 10,000 docs,
an index over 20 MB or an output that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--base-url': 'baseUrl=', '--ext': 'ext=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The docs under `inputs`, as [{ file, rel }]: rel the path under its folder, or a lone file's name. */
const docsOf = (inputs) => inputs.flatMap((input) => (isFolder(input) ? docsAndNotes(input).map((file) => ({ file, rel: path.relative(input, file) })) : [{ file: input, rel: path.basename(input) }]));

/** `file`'s size, modified time and SHA-256, as the index file keeps each doc's to know it unchanged: { size, mtime, hash }. */
export function stampOf(file) {
  const { size, mtimeMs } = fs.statSync(file);
  return { size, mtime: mtimeMs, hash: createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
}

/**
 * `index` (createIndex, every doc added) as the index file's value: docs ([{ file, url? }]) by `urls` (file to address), sections,
 * words, and `sources`, every doc read in order as [{ file, size, mtime, hash }] (stampOf), docs with no section too.
 */
export function indexFile(index, urls = new Map(), sources = []) {
  const docs = [];
  const at = new Map();
  const sections = [];
  const words = new Map();
  for (const { file, section, tf, length } of index.entries()) {
    if (!at.has(file)) at.set(file, docs.push(urls.has(file) ? { file, url: urls.get(file) } : { file }) - 1);
    const s = sections.push([at.get(file), section.heading, section.anchor, section.path, length, section.blocks.flatMap((b) => [b.path, b.text])]) - 1;
    for (const [word, n] of tf) {
      if (!words.has(word)) words.set(word, []);
      words.get(word).push(s, n);
    }
  }
  return { format: INDEX_FORMAT, version: INDEX_VERSION, docs, sections, words: Object.fromEntries(words), sources };
}

/** `value` (indexFile) as the file's text, or null, said on stderr, when it is over 20 MB. */
export function indexText(value, io) {
  const text = `${JSON.stringify(value)}\n`;
  const bytes = Buffer.byteLength(text);
  if (bytes <= MAX_INDEX_BYTES) return text;
  io.stderr(`the index is ${(bytes / 1024 / 1024).toFixed(1)} MB, over the 20 MB a page should load; index a smaller folder\n`);
  return null;
}

/** Writes `value` (indexFile) to `output` and says so on stderr; false, said on stderr, when it is too big or cannot be written. */
export function writeIndex(output, value, io) {
  const text = indexText(value, io);
  if (text === null) return false;
  try {
    fs.writeFileSync(output, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), false;
  }
  io.stderr(`${shown(output)}: ${value.docs.length} ${value.docs.length === 1 ? 'doc' : 'docs'}, ${value.sections.length} ${value.sections.length === 1 ? 'section' : 'sections'}\n`);
  return true;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to index');
  if (files.includes('-')) throw new UsageError('index reads files and folders, not stdin');
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (opts.baseUrl !== undefined && root === null) throw new UsageError(`--base-url takes an http or https address, not ${shown(opts.baseUrl)}`);
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  // The index written last time (-o docs/search.json) is not a doc; read it as one and the next run fails.
  const docs = docsOf(files).filter(({ file }) => output === null || !sameFile(file, output));
  if (docs.length > MAX_DOCS) return io.stderr(`${docs.length} docs to index, over the ${MAX_DOCS.toLocaleString('en')} an index holds; index a smaller folder\n`), 2;
  const index = createIndex();
  const urls = new Map();
  const sources = [];
  let failed = false;
  for (const { file, rel } of docs) {
    // Stamped before it is read: a doc changed in between is stale next time, never wrongly current.
    let stamp = null;
    try {
      stamp = stampOf(file);
    } catch {} // unreadable: loadDoc says so
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    index.add(input.name, Array.isArray(input.doc) ? input.doc : isMap(input.doc) ? input.doc.blocks : []);
    sources.push({ file: input.name, ...stamp });
    const page = rel.split(path.sep).join('/').replace(/\.(json|md|markdown)$/i, ext === '/' ? '/' : ext);
    if (root !== null) urls.set(input.name, new URL(page.split('/').map(encodeURIComponent).join('/'), root).href);
  }
  if (failed) return 2;
  const value = indexFile(index, urls, sources);
  if (output !== null) return writeIndex(output, value, io) ? 0 : 2;
  const text = indexText(value, io);
  return text === null ? 2 : (io.stdout(text), 0);
}

export const readme = `## Index

\`\`\`console
$ npx portable-doc index docs -o search.json --base-url https://example.org/docs/
search.json: 2 docs, 7 sections
\`\`\`

The search index of a folder as one compact JSON file, so a static docs site
(a Hugo, Next.js or plain HTML one) can search its pages with no server and no
index of its own. It holds what \`search\` builds: each doc split at its
headings, nested ones too, each section's heading, \`#anchor\`, block paths and
texts, each folded word with the sections that hold it and its weight there,
a heading word three times, and each doc's size, modified time and SHA-256,
so \`search --index\` answers from the file while the docs are unchanged. The reader \`@portable-doc/cli/search-reader\` is one
file with no imports, so a browser loads it as is, and \`searchFile(index,
words, { limit })\` answers with the sections \`search --json\` gives, in the
same order with the same scores and snippets, plus each doc's \`url\`:

\`\`\`js
import { searchFile } from './search-reader.js';
const index = await (await fetch('/search.json')).json();
searchFile(index, 'install windows', { limit: 5 }); // [{ file, url, heading, anchor, score, snippet, ... }]
\`\`\`

\`--base-url\` gives each doc a page address, its path under the folder with
\`.json\`, \`.md\` or \`.markdown\` replaced by \`--ext\` (\`.html\` by default,
or \`/\` for folder-style addresses); with no \`-o\` the index goes to stdout.
At most 10,000 docs, and an index over 20 MB stops with a message. Exit 0
when written, 2 for a usage error, an unreadable file, bad JSON, a file that is
not a doc or an index too big to write.`;
