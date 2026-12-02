// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename`: move a doc to a new path and rewrite every link to it across a folder.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { pathHref, wikiTarget } from '../wikilink-links.js';
import { wikiPages, wikilinks } from '../wikilinks.js';
import { shown } from '../words.js';
import { addresses, isRelative, target } from './links.js';
import { moved } from './relink.js';

export const order = 8.61;
export const synopsis = '<old.json> <new.json> [--root <folder>] [--dry-run]';
export const summary = 'move a doc to a new path and rewrite every link to it across the folder';
export const MAX_DOCS = 10_000;
export const MAX_DOC_BYTES = 32 * 1024 * 1024;
export const usage = `Usage: portable-doc rename <old.json> <new.json> [--root <folder>] [--dry-run] [--json]

Moves the doc, refusing to overwrite a file, and rewrites, in every doc under the root, each
relative address to it (its #fragment kept, the path made relative to each linking doc) and each
[[wikilink]] that names it by file name; a [[wikilink]] by title is left, as the title is the same.
The doc's own relative addresses are rewritten so they still name the same files from its new folder.
It prints the move, then one line per address: the file, the block path, old -> new.
  --root <folder>  the docs to rewrite (default: the git top, else the current folder),
            less those portable-doc.json's exclude globs leave out
  --dry-run  print what would change; move and write nothing
  --json    print { moved: { from, to }, changed: [{ file, path, from, to }] }
A doc that would not validate after the change, or whose rewrite would change a value, refuses the
move: nothing is written. At most ${MAX_DOCS} docs are read, each at most 32 MiB, else it stops.
Exit: 0 moved (or, with --dry-run, would move), 2 usage error, a refused move or an unwritable file.`;

export const flags = { '--root': 'root=', '--dry-run': 'dryRun', '--json': 'json' };
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const baseOf = (file) => path.basename(file).replace(/\.json$/i, '');

/** The git top above the current folder, else the current folder. */
export function gitTop() {
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    if (path.dirname(dir) === dir) return process.cwd();
  }
}

/** The address of `dest` from the folder `from`: a bare name stays bare, else a path in this folder starts ./ */
export function hrefTo(from, dest, part) {
  const bare = pathHref(path.relative(from, dest).split(path.sep));
  return bare.startsWith('../') || !/^\.\.?\//.test(part) ? bare : `./${bare}`;
}

/**
 * Rewrites in place, in `docs` ([{ file, doc }], files absolute), for the move of `oldAbs` to `newAbs`: each
 * relative address to it (its #fragment kept, made relative to each linking doc), each [[wikilink]] naming it
 * by file name, and the moved doc's own relative addresses. Gives [{ file, after, doc, places: [{ path, from, to }] }]:
 * each doc it rewrote, and the moved one always, `after` its path after the move. The MCP rename_doc tool shares it.
 */
export function rewriteLinks(docs, oldAbs, newAbs) {
  const pages = wikiPages(docs);
  const ownPage = pages.find((p) => p.file === oldAbs);
  const own = docs.find((d) => d.file === oldAbs)?.doc;
  const title = isMap(own) && typeof own.title === 'string' ? own.title.trim().toLowerCase() : '';
  const newBase = baseOf(newAbs);

  const edits = [];
  for (const { file, doc } of docs) {
    const after = file === oldAbs ? newAbs : file;
    const places = [];
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      if (at !== oldAbs && file !== oldAbs) continue;
      const part = a.href.replace(/[?#][\s\S]*$/, '');
      const next = hrefTo(path.dirname(after), at === oldAbs ? newAbs : at, part);
      const href = next === part ? null : moved(a.href, part, next);
      if (href !== null) places.push({ path: a.path, from: a.href, to: href, set: (h) => a.sets.forEach((s) => s(h)) });
    }
    for (const w of wikilinks(blocksOf(doc))) {
      const cut = w.target.indexOf('#');
      const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
      if (page === '' || page.toLowerCase() === title || page.toLowerCase() !== ownPage.base) continue;
      if (wikiTarget(page, pages, undefined)?.page !== ownPage || newBase === page) continue;
      const next = newBase + (cut < 0 ? '' : w.target.slice(cut));
      places.push({ path: w.path, from: w.href, to: `[[${next}]]`, set: () => w.set(next) });
    }
    if (!places.length && file !== oldAbs) continue;
    for (const p of places) p.set(p.to);
    edits.push({ file, after, doc, places: places.map(({ path: at, from, to }) => ({ path: at, from, to })) });
  }
  return edits;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (words.length !== 2) throw new UsageError('give the doc and its new path: rename <old.json> <new.json>');
  const [from, to] = words;
  if (![from, to].every((f) => /\.json$/i.test(f))) throw new UsageError('both paths end in .json');
  const [oldAbs, newAbs] = [path.resolve(from), path.resolve(to)];
  if (oldAbs === newAbs) throw new UsageError('the new path is the old one');
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  if (fs.existsSync(newAbs)) return refuse(`${shown(to)} is there already; rename does not overwrite it`);
  const root = opts.root ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  const own = await loadDoc(from, io);
  if (own.failure) throw new UsageError(`${own.name}: ${own.failure.message}`);

  const list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  if (!list.includes(oldAbs)) list.push(oldAbs);
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files under ${shown(root)}, more than ${MAX_DOCS}; give a smaller --root`);
  const docs = [];
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(path.relative('.', file))} is over 32 MiB; give a --root without it`);
    const input = file === oldAbs ? own : await loadDoc(file, io);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (!input.failure) docs.push({ file, doc: input.doc });
  }
  const edits = rewriteLinks(docs, oldAbs, newAbs).map((e) => ({ ...e, name: path.relative('.', e.after), rewrite: e.places.length > 0 }));
  const changed = edits.flatMap((e) => e.places.map((p) => ({ file: e.name, ...p })));

  // Nothing is written until every rewritten doc validates and keeps its values.
  for (const e of edits.filter((x) => x.rewrite)) {
    const result = validate(e.doc);
    if (!result.ok) return refuse(`${errorLine(shown(e.name), result.errors[0])}\nafter the rename it would not validate, so nothing was moved`);
    const lossy = lossyAt(readUtf8(e.file).replace(/^﻿/, ''));
    if (lossy) return refuse(`${shown(e.name)}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was moved`);
  }

  const moveLine = `${shown(from)} -> ${shown(to)}${opts.dryRun ? ' (dry run)' : ''}\n`;
  if (!opts.dryRun) {
    try {
      fs.mkdirSync(path.dirname(newAbs), { recursive: true });
      fs.copyFileSync(oldAbs, newAbs, fs.constants.COPYFILE_EXCL);
      for (const e of edits) if (e.rewrite) fs.writeFileSync(e.after, jsonText(e.doc));
      fs.unlinkSync(oldAbs);
    } catch (error) {
      return refuse(`cannot rename: ${writeWords(error)}`);
    }
  }
  if (opts.json) io.stdout(jsonText({ moved: { from, to }, changed }));
  else io.stdout(moveLine + changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`).join(''));
  return 0;
}

export const readme = `## Rename

\`\`\`console
$ npx portable-doc rename guide/setup.json guide/install.json
guide/setup.json -> guide/install.json
guide/intro.json: /blocks/2: ./setup.json#ports -> ./install.json#ports
notes/todo.json: /blocks/0: ../guide/setup.json -> ../guide/install.json
notes/todo.json: /blocks/4: [[setup]] -> [[install]]
\`\`\`

Moving a doc by hand breaks every link to it, and \`relink\` needs each old
and new address worked out per folder. \`rename\` moves the doc (it never
overwrites a file) and rewrites, in every doc under the root, each relative
address to it, its \`#fragment\` kept and its path made relative to the doc
that links it, and each \`[[wikilink]]\` that names it by file name. A
wikilink by title is left, as the title did not change. The moved doc's own
relative addresses are rewritten too, so they name the same files from its
new folder. It prints the move, then one line per address it rewrote.

The root is the git top (the current folder outside git), or \`--root
<folder>\`, less the folders \`portable-doc.json\` excludes. \`--dry-run\`
prints the same lines and writes nothing; \`--json\` prints \`{ moved: { from,
to }, changed: [{ file, path, from, to }] }\`. A doc that would not validate
after the change, or whose rewrite would change a value as \`format\` sees
it, refuses the move and nothing is written (exit 2), and so does a new path
that is there already. It reads at most 10,000 docs, each at most 32 MiB,
and stops with a message past that; a \`.json\` file that is not a doc, such
as \`package.json\`, is skipped.`;
