// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish --readme <doc>`: a repo's README.md written from one doc as GitHub-flavoured Markdown,
// each relative link and image path set to resolve from the README's folder; --check says whether it is stale.

import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { varsFor } from './config.js';
import { existsInside, insideFolder, readInside, writeInside } from './inside-folder.js';
import { addresses, isRelative, target } from './link-list.js';
import { loadDoc } from './load-doc.js';
import { UsageError, errorLine, moreLine, readWords, writeWords } from './shared.js';
import { fillVars } from './vars.js';
import { shown } from './words.js';

// The options of a site publish; none of them goes with --readme.
const SITE_OPTS = ['to', 'name', 'version', 'bundles', 'menu', 'docsifyIds', 'dryRun', 'watch', 'prune', 'sitemap', 'baseUrl', 'ext', 'latest', 'tagPages', 'search', 'incremental', 'clean'];
// The first line of a README this command wrote: what lets it write over the file again.
const MARK = /^<!-- Generated from .* by portable-doc publish --readme; edit that doc, not this file\. -->\n/;
const posix = (rel) => rel.split(path.sep).join('/');

/** The repo: the nearest folder up from `from` that holds .git, else `from` itself. */
export function repoRoot(from) {
  for (let dir = from; ; ) {
    if (existsInside(dir, '.git')) return dir;
    const up = path.dirname(dir);
    if (up === dir) return from;
    dir = up;
  }
}

/**
 * The README's text for `doc` (read from `file`): a generated-file comment naming `source`, then the doc as
 * GitHub-flavoured Markdown, each relative address that stays inside `root` set to resolve from `outDir`, a link
 * to a .json doc as its .md page. An address that leaves the repo (../, or a symlink that leads out) is left as
 * written and named on stderr.
 */
export function readmeText(doc, { file, name, source, root, outDir }, io) {
  const copy = structuredClone(doc);
  for (const a of addresses(Array.isArray(copy) ? copy : copy.blocks)) {
    if (!isRelative(a.href) || target(a.href) === '') continue;
    const at = path.resolve(path.dirname(file), target(a.href));
    if (insideFolder(root, at, { self: true }) === null) {
      io.stderr(`${shown(name)}: ${shown(a.href)} at ${shown(a.path)} leads out of the repo; left as written\n`);
      continue;
    }
    const rel = posix(path.relative(outDir, at)).replace(/\.json$/i, '.md');
    const tail = a.href.slice(a.href.search(/[?#]|$/));
    const href = rel.split('/').map(encodeURIComponent).join('/') + tail;
    // A bare a/b.md reads as no address at all to the Markdown writer, so one down or across starts ./.
    for (const set of a.sets) set(href.startsWith('../') ? href : `./${href}`);
  }
  // A README opens with its # heading: the doc's title, unless its first block is a level 1 heading already.
  const blocks = Array.isArray(copy) ? copy : copy.blocks;
  const title = Array.isArray(copy) || typeof copy.title !== 'string' ? '' : copy.title.trim();
  if (title !== '' && !(blocks[0]?.type === 'heading' && blocks[0].level === 1)) blocks.unshift({ type: 'heading', level: 1, content: [{ type: 'text', value: title }] });
  // The doc's path inside an HTML comment, < > and line breaks %-escaped: no --> can end the comment early.
  const named = encodeURI(source);
  return `<!-- Generated from ${named} by portable-doc publish --readme; edit that doc, not this file. -->\n\n${toMarkdown(copy, { callouts: 'github' })}`;
}

/** publish --readme: the exit code. */
export async function publishReadme(files, opts, io) {
  if (files.length) throw new UsageError('publish --readme <doc> takes no folder');
  const extra = SITE_OPTS.find((key) => opts[key] !== undefined && opts[key] !== false);
  if (extra !== undefined) throw new UsageError('--readme goes with -o, --check and --force only');
  if (opts.readme === '' || opts.readme === '-') throw new UsageError('--readme takes a doc file');
  const cwd = process.cwd();
  const root = repoRoot(cwd);
  const output = opts.output ?? path.join(path.relative(cwd, root) || '.', 'README.md');
  if (output === '-') throw new UsageError('-o takes the README file to write');
  const file = path.resolve(opts.readme);
  if (insideFolder(root, file) === null) throw new UsageError(`${shown(opts.readme)} is not inside the repo, ${shown(root)}`);
  // By real path: ../ out of the repo, or a folder on the way that is a symlink leading out, is refused.
  const out = path.resolve(output);
  if (insideFolder(root, out) === null) throw new UsageError(`-o ${shown(output)} is not inside the repo, ${shown(root)}: a README is written inside it`);
  const input = await loadDoc(opts.readme, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) return io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more)), 1;
  const doc = fillVars(input.doc, varsFor(opts.readme)).doc;
  const text = readmeText(doc, { file, name: input.name, source: posix(path.relative(root, file)), root, outDir: path.dirname(out) }, io);
  let old = null;
  try {
    old = readInside(root, out, { encoding: 'utf8' });
  } catch (error) {
    if (error.code !== 'ENOENT') return io.stderr(`${shown(output)}: cannot read: ${readWords(error)}\n`), 2;
  }
  if (opts.check) {
    if (old === text) return io.stdout(`${shown(output)}: up to date with ${shown(opts.readme)}\n`), 0;
    io.stderr(`${shown(output)}: ${old === null ? 'missing' : 'stale'}; portable-doc publish --readme ${shown(opts.readme)} writes it again\n`);
    return 1;
  }
  if (old === text) return io.stderr(`${shown(output)}: already up to date with ${shown(opts.readme)}\n`), 0;
  if (old !== null && !MARK.test(old) && !opts.force) {
    io.stderr(`${shown(output)}: not written by publish --readme (no generated comment at its top); not overwritten (--force overwrites it)\n`);
    return 1;
  }
  try {
    writeInside(root, out, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: written from ${shown(opts.readme)}\n`);
  return 0;
}
