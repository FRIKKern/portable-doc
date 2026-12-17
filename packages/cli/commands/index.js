// SPDX-License-Identifier: Apache-2.0
// `portable-doc index`: the search index of a folder of docs as one JSON file, for a static site to rank sections as search does.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { MAX_DOCS, indexBuilder, tooBig } from '../index-file.js';
import { loadDoc } from '../load-doc.js';
import { INDEX_FORMAT, INDEX_VERSION } from '../search-reader.js';
import { UsageError, parseArgs, sameFile, writeWords } from '../shared.js';
import { sitemapPages, sitemapRefusal, writeSitemap } from '../sitemap.js';
import { shown } from '../words.js';
import { EXT, feedRoot } from './feed.js';

export const order = 7.615;
export const synopsis = '<file or folder...>';
export const summary = 'write the search index of a folder as one JSON file a static site loads, ranked as search ranks';
export const usage = `Usage: portable-doc index <file | folder...> [-o out] [--base-url <url>] [--ext .html] [--sitemap [--force]]

Builds the index search builds, each doc split into its heading sections with words folded and
common words left out as search does, and writes it as one compact JSON file: each doc's path,
each section's heading, #anchor, block paths and texts, and each word with the sections that
hold it and its weight there (a heading word counts three times), and each doc's size, time and
sha256, so search --index answers from the file while they hold. The browser-safe reader
@portable-doc/cli/search-reader answers a query on the file with search's ranking and snippets.
A folder stands for every .json doc and .md or .markdown note under it. At most 10,000 docs.
  -o, --output <f>   the file to write (stdout when not given); inside the folder it is not read as a doc
  --base-url <url>   give each doc a page address: its path under the folder, under this http or https address
  --ext <e>          what replaces .json, .md or .markdown in each address: .html (the default), another .ext or /
  --sitemap          with --base-url and -o: also write sitemap.xml beside the index, each page's address and the day
                     its doc last changed (its last git commit, else its file's time), and robots.txt naming it; a doc
                     with meta.draft or meta.noindex true is left out
  --force            with --sitemap: overwrite a robots.txt, or a sitemap.xml index did not write, already there (else
                     robots.txt is kept as it is, and such a sitemap.xml is kept and stops the sitemap with exit 2)
Exit: 0 written, 2 usage error, unreadable file, bad JSON, a file that is not a doc, over 10,000 docs,
an index over 20 MB, an output that cannot be written or, without --force, a sitemap.xml there that index did not write.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--base-url': 'baseUrl=', '--ext': 'ext=', '--sitemap': 'sitemap', '--force': 'force' };

const hashOf = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** A doc as the index file stamps it, so search can tell the file is current: [file, size, mtime in ms, sha256 of its bytes]. */
export function stampOf(file) {
  const { size, mtimeMs } = fs.statSync(file);
  return [file, size, mtimeMs, hashOf(file)];
}

/**
 * Whether the index file `saved` (parsed) was written from `files` as they are now: the same files in the same
 * order, each with its stamped size and mtime, or the same bytes (its sha256). `needsHash(file)` can require
 * the hash even when size and mtime match. Never throws.
 */
export function isCurrent(saved, files, needsHash) {
  const stamps = saved?.format === INDEX_FORMAT && saved.version === INDEX_VERSION ? saved.stamps : undefined;
  if (!Array.isArray(stamps) || stamps.length !== files.length) return false;
  try {
    return files.every((file, i) => {
      const [name, size, time, hash] = Array.isArray(stamps[i]) ? stamps[i] : [];
      if (name !== file) return false;
      const now = fs.statSync(file);
      return (now.size === size && now.mtimeMs === time && !needsHash?.(file)) || hashOf(file) === hash;
    });
  } catch {
    return false;
  }
}

/** The docs under `inputs`, as [{ file, rel, dir }]: rel the path under folder dir, or a lone file's name and folder. */
const docsOf = (inputs) => inputs.flatMap((input) => (isFolder(input) ? docsAndNotes(input).map((file) => ({ file, rel: path.relative(input, file), dir: input })) : [{ file: input, rel: path.basename(input), dir: path.dirname(input) }]));

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to index');
  if (files.includes('-')) throw new UsageError('index reads files and folders, not stdin');
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (opts.baseUrl !== undefined && root === null) throw new UsageError(`--base-url takes an http or https address, not ${shown(opts.baseUrl)}`);
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (opts.sitemap && (root === null || output === null)) throw new UsageError('--sitemap needs --base-url and -o: it names each page by its address, beside the index');
  if (opts.force && !opts.sitemap) throw new UsageError('--force goes with --sitemap');
  // The index written last time (-o docs/search.json) is not a doc; read it as one and the next run fails.
  const docs = docsOf(files).filter(({ file }) => output === null || !sameFile(file, output));
  if (docs.length > MAX_DOCS) return io.stderr(`${docs.length} docs to index, over the ${MAX_DOCS.toLocaleString('en')} an index holds; index a smaller folder\n`), 2;
  const builder = indexBuilder({ root, ext });
  let failed = false;
  const pages = []; // { file, rel, dir, doc } for --sitemap
  for (const { file, rel, dir } of docs) {
    // Stamped before it is read: a doc changed in between then looks stale to search, never current.
    let stamp = null;
    try {
      stamp = stampOf(file);
    } catch {}
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    builder.add(input.name, rel.split(path.sep).join('/'), input.doc, stamp);
    if (opts.sitemap) pages.push({ file, rel: rel.split(path.sep).join('/'), dir, doc: input.doc });
  }
  if (failed) return 2;
  const { value, text, bytes } = builder.done();
  const big = tooBig(bytes);
  if (big) return io.stderr(`${big}; index a smaller folder\n`), 2;
  if (output === null) return io.stdout(text), 0;
  // A sitemap.xml there that index did not write stops the run before the index is written, so nothing changes.
  const refused = opts.sitemap ? sitemapRefusal(path.dirname(output), sitemapPages(pages, root, ext), root, opts.force) : null;
  if (refused) return io.stderr(refused), 2;
  try {
    fs.writeFileSync(output, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: ${value.docs.length} ${value.docs.length === 1 ? 'doc' : 'docs'}, ${value.sections.length} ${value.sections.length === 1 ? 'section' : 'sections'}\n`);
  return opts.sitemap ? writeSitemap(path.dirname(output), sitemapPages(pages, root, ext), root, opts.force, io) : 0;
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
texts, and each folded word with the sections that hold it and its weight there,
a heading word three times. The reader \`@portable-doc/cli/search-reader\` is one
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
\`--sitemap\` also writes \`sitemap.xml\` beside the index, each page's
address with the day its doc last changed in git, and \`robots.txt\` naming
it (one already there is kept unless \`--force\`); drafts and docs with
\`meta.noindex\` are left out. A \`sitemap.xml\` already there that index did
not write is kept too, and nothing is written (exit 2), unless \`--force\`.
At most 10,000 docs, and an index over 20 MB stops with a message. Exit 0
when written, 2 for a usage error, an unreadable file, bad JSON, a file that is
not a doc or an index too big to write.`;
