// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish --readme <doc>`: a repo's README.md written from one doc as GitHub Markdown, its relative
// links and images made to resolve from the README's folder, and `--check` to say when it is stale.
// Every file is reached through inside-folder.js: the doc and the README stay inside the repo by real path.

import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { varsFor } from './config.js';
import { insideFolder, isFileInside, readInside, writeInside, existsInside } from './inside-folder.js';
import { addresses, isRelative, target } from './link-list.js';
import { UsageError, errorLine, isRenderable, moreLine, parseDoc } from './shared.js';
import { fillVars } from './vars.js';
import { shown } from './words.js';

// The first line of a README this command wrote; one without it is a hand-written README.
const MARK = /^<!-- Generated from .* by portable-doc publish --readme\. /;
const OWN_OPTS = new Set(['readme', 'output', 'check', 'force']);

/** The repo `cwd` is in: the nearest folder up holding .git, else `cwd` itself. */
function repoOf(cwd) {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (existsInside(dir, '.git')) return dir;
    if (path.dirname(dir) === dir) return cwd;
  }
}

/** `href` (relative to the doc's folder) as the README's folder reads it; a link to a doc names its .md page. */
export function readmeHref(href, docDir, outDir) {
  const cut = href.search(/[?#]/);
  const rel = path.relative(outDir, path.resolve(docDir, target(href))).split(path.sep).join('/');
  const page = /\.json$/i.test(rel) ? rel.replace(/\.json$/i, '.md') : rel;
  const encoded = page.split('/').map(encodeURIComponent).join('/');
  // A bare a/b.md reads as no address to the Markdown writer, so a link down or across starts ./.
  return (encoded.startsWith('../') ? encoded : `./${encoded}`) + (cut === -1 ? '' : href.slice(cut));
}

/** The README's text for `doc` (a parsed, valid doc) read from `docRel`, written at `outDir`. */
export function readmeText(doc, docRel, docDir, outDir) {
  const copy = structuredClone(doc);
  const blocks = Array.isArray(copy) ? copy : copy.blocks;
  for (const a of addresses(blocks)) {
    if (!isRelative(a.href)) continue;
    const href = readmeHref(a.href, docDir, outDir);
    for (const set of a.sets) set(href);
  }
  // The title as the page's # heading, unless the doc opens with one.
  const title = Array.isArray(copy) ? undefined : copy.title;
  if (typeof title === 'string' && title.trim() !== '' && !(blocks[0]?.type === 'heading' && blocks[0].level === 1)) blocks.unshift({ type: 'heading', level: 1, text: title });
  // The doc's path in an HTML comment: no -- or > of it can end the comment early.
  const named = docRel.replace(/-(?=-)/g, '%2D').replace(/>/g, '%3E');
  return `<!-- Generated from ${named} by portable-doc publish --readme. Edit the doc, then run it again. -->\n\n${toMarkdown(copy, { callouts: 'github' })}`;
}

/** Runs publish --readme: 0 written or up to date, 1 an invalid doc, a stale README (--check) or a hand-written one in the way, 2 cannot read or write. */
export function publishReadme(files, opts, io) {
  if (files.length !== 0) throw new UsageError('publish --readme takes the doc as its value: publish --readme <doc> [-o README.md]');
  const other = Object.keys(opts).find((name) => !OWN_OPTS.has(name));
  if (other !== undefined) throw new UsageError('--readme goes with -o, --check and --force only');
  if (opts.readme === '-' || opts.output === '-') throw new UsageError('--readme reads a doc file and writes a file: no -');
  const output = opts.output ?? 'README.md';
  const cwd = process.cwd();
  const root = repoOf(cwd);
  const docAt = path.resolve(cwd, opts.readme);
  const outAt = path.resolve(cwd, output);
  // By real path: a ../ or a symlink that leads out of the repo is refused, the doc and the README alike.
  const docReal = isFileInside(root, docAt) ? insideFolder(root, docAt) : null;
  if (docReal === null) return io.stderr(`${shown(opts.readme)}: not a file inside the repo (${shown(root)}); nothing written\n`), 2;
  if (insideFolder(root, outAt) === null) return io.stderr(`${shown(output)}: outside the repo (${shown(root)}); nothing written\n`), 2;
  let input;
  try {
    input = parseDoc(opts.readme, readInside(root, docAt, { encoding: 'utf8' }));
  } catch (error) {
    return io.stderr(`${shown(opts.readme)}: ${error.code === 'ETOOBIG' ? 'too big to read' : 'cannot be read'}\n`), 2;
  }
  if (input.failure) return io.stderr(`${shown(opts.readme)}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${shown(opts.readme)}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) return io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more)), 1;
  const docRel = path.relative(root, docAt).split(path.sep).join('/');
  const text = readmeText(fillVars(input.doc, varsFor(docAt)).doc, docRel, path.dirname(docAt), path.dirname(outAt));
  let old = null;
  try {
    old = readInside(root, outAt, { encoding: 'utf8' }).replace(/\r\n/g, '\n');
  } catch (error) {
    if (error.code !== 'ENOENT') return io.stderr(`${shown(output)}: cannot be read (${error.code ?? error.message}); nothing written\n`), 2;
  }
  if (opts.check) {
    if (old === text) return io.stderr(`${shown(output)}: up to date with ${shown(opts.readme)}\n`), 0;
    return io.stderr(`${shown(output)}: stale; run portable-doc publish --readme ${shown(opts.readme)} -o ${shown(output)}\n`), 1;
  }
  if (old !== null && !MARK.test(old) && !opts.force) return io.stderr(`${shown(output)}: not written by publish --readme (no generated comment at its top); give --force to replace it\n`), 1;
  if (old === text) return io.stderr(`${shown(output)}: unchanged\n`), 0;
  try {
    writeInside(root, outAt, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot be written (${error.code ?? error.message})\n`), 2;
  }
  io.stderr(`${shown(output)}: written from ${shown(opts.readme)}\n`);
  return 0;
}
