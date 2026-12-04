// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename`: move a doc to a new path, or retitle it, and rewrite every link to it across a folder.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { retitle } from '../rename-title.js';
import { UsageError, errorLine, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { hrefTo as hrefFrom } from '../move-section-core.js';
import { wikiTarget } from '../wikilink-links.js';
import { wikiPages, wikilinks } from '../wikilinks.js';
import { shown } from '../words.js';
import { addresses, isRelative, target } from './links.js';
import { moved } from './relink.js';

export const order = 8.61;
export const synopsis = '<old.json> [<new.json>] [--title <title>] [--root <folder>] [--dry-run]';
export const summary = 'move or retitle a doc and rewrite every link to it across the folder';
export const MAX_DOCS = 10_000;
export const MAX_DOC_BYTES = 32 * 1024 * 1024;
export const usage = `Usage: portable-doc rename <old.json> [<new.json>] [--title <title>] [--root <folder>] [--dry-run] [--json]
       portable-doc rename <folder> <new-folder> [--root <folder>] [--force] [--dry-run] [--json]

Moves the doc, refusing to overwrite a file, and rewrites, in every doc under the root, each
relative address to it (its #fragment kept, the path made relative to each linking doc) and each
[[wikilink]] that names it by file name; a [[wikilink]] by title is left, unless --title changes it.
The doc's own relative addresses are rewritten so they still name the same files from its new folder.
It prints the move and the new title, then one line per change: the file, the block path, old -> new.
A folder moves every file under it (docs, images, any file) to the same place under the new folder,
with git mv where git tracks it, and in one pass rewrites each link into the folder, each link out of
a moved doc and each link between moved docs whose address changed; [[wikilinks]] are left, as no file
name changes. It prints one line per file moved, then the changes. A folder into itself is refused.
  --title <title>  give the doc this title (with or without a new path), and its first h1 when that
            reads the old title, and rewrite each [[Old title]], [[Old title#Heading]] or
            [[Old title|words]] that names it to the new title, the #Heading and words kept;
            it refuses an old title that is another doc's title or file name too, naming both,
            and a new title that is another doc's
  --root <folder>  the docs to rewrite (default: the git top, else the current folder),
            less those portable-doc.json's exclude globs leave out
  --force   with a folder, overwrite a file that is there already at a new place; without it, refused
  --dry-run  print what would change; move and write nothing
  --json    print { moved: { from, to }, retitled: { from, to }, changed: [{ file, path, from, to }] },
            moved only on a move and retitled only with --title; a folder adds files: [{ from, to }]
A doc that would not validate after the change, or whose rewrite would change a value, refuses the
move: nothing is written. At most ${MAX_DOCS} docs are read, each at most 32 MiB, else it stops.
Exit: 0 renamed (or, with --dry-run, would be), 2 usage error, a refused rename or an unwritable file.`;

export const flags = { '--root': 'root=', '--title': 'title=', '--force': 'force', '--dry-run': 'dryRun', '--json': 'json' };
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
export const hrefTo = (from, dest, part) => hrefFrom(from, dest, part, path);

/**
 * Rewrites in place, in `docs` ([{ file, doc }], files absolute), for the move of `oldAbs` to `newAbs`: each
 * relative address to it (its #fragment kept, made relative to each linking doc), each [[wikilink]] naming it
 * by file name, and the moved doc's own relative addresses. Gives [{ file, after, doc, places: [{ path, from, to }] }]:
 * each doc it rewrote, and the moved one always, `after` its path after the move. The MCP rename_doc tool shares it.
 */
export function rewriteLinks(docs, oldAbs, newAbs) {
  return rewriteMoves(docs, (at) => (at === oldAbs ? newAbs : at), oldAbs);
}

/**
 * rewriteLinks for any set of moves: `placeOf(abs)` gives each absolute path's place after the move, itself when
 * it stays. Each relative address whose target moved, or that sits in a moved doc, is made relative to the doc's
 * new folder; one that still names the same file is left. `one`, the moved doc of a single-doc rename, also has
 * each [[wikilink]] naming it by file name rewritten. Gives each doc it rewrote and each moved doc.
 */
export function rewriteMoves(docs, placeOf, one) {
  const pages = one === undefined ? [] : wikiPages(docs);
  const ownPage = pages.find((p) => p.file === one);
  const own = docs.find((d) => d.file === one)?.doc;
  const title = isMap(own) && typeof own.title === 'string' ? own.title.trim().toLowerCase() : '';
  const newBase = one === undefined ? '' : baseOf(placeOf(one));

  const edits = [];
  for (const { file, doc } of docs) {
    const after = placeOf(file);
    const places = [];
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      const dest = placeOf(at);
      if (dest === at && after === file) continue;
      const part = a.href.replace(/[?#][\s\S]*$/, '');
      const next = hrefTo(path.dirname(after), dest, part);
      const href = next === part ? null : moved(a.href, part, next);
      if (href !== null) places.push({ path: a.path, from: a.href, to: href, set: (h) => a.sets.forEach((s) => s(h)) });
    }
    for (const w of ownPage ? wikilinks(blocksOf(doc)) : []) {
      const cut = w.target.indexOf('#');
      const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
      if (page === '' || page.toLowerCase() === title || page.toLowerCase() !== ownPage.base) continue;
      if (wikiTarget(page, pages, undefined)?.page !== ownPage || newBase === page) continue;
      const next = newBase + (cut < 0 ? '' : w.target.slice(cut));
      places.push({ path: w.path, from: w.href, to: `[[${next}]]`, set: () => w.set(next) });
    }
    if (!places.length && after === file) continue;
    for (const p of places) p.set(p.to);
    edits.push({ file, after, doc, places: places.map(({ path: at, from, to }) => ({ path: at, from, to })) });
  }
  return edits;
}

/** Reads each file of `list` as a doc, `known` already read; a .json file that is not a doc (package.json, a bad one) holds no link to rewrite. */
async function readDocs(list, io, known = new Map()) {
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files to read, more than ${MAX_DOCS}; give a smaller --root`);
  const docs = [];
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(path.relative('.', file))} is over 32 MiB; give a --root without it`);
    const input = known.get(file) ?? (await loadDoc(file, io));
    if (!input.failure) docs.push({ file, doc: input.doc });
  }
  return docs;
}

/** Why the rewritten docs of `touched` cannot be written (one that would not validate or would change a value), else null. */
function unwritable(touched, docs, afterOf) {
  for (const file of touched) {
    const name = path.relative('.', afterOf(file));
    const result = validate(docs.find((d) => d.file === file).doc);
    if (!result.ok) return `${errorLine(shown(name), result.errors[0])}\nafter the rename it would not validate, so nothing was changed`;
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) return `${shown(name)}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was changed`;
  }
  return null;
}

/** Moves `from` to `to` (its folder made), with git mv when git tracks it, else as a plain rename. */
function moveFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    execFileSync('git', ['mv', '-f', path.basename(from), path.relative(path.dirname(from), to)], { cwd: path.dirname(from), stdio: 'ignore' });
  } catch {
    // Not in git, not tracked or no git: the plain rename below moves it.
  }
  if (fs.lstatSync(from, { throwIfNoEntry: false })) fs.renameSync(from, to);
}

/** `rename <folder> <new folder>`: every file under it to the same place under the new one, every link in, out and within rewritten. */
async function moveFolder(from, to, opts, io) {
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  if (opts.title !== undefined) throw new UsageError('--title retitles one doc; give a .json doc, not a folder');
  const [oldDir, newDir] = [path.resolve(from), path.resolve(to)];
  if (oldDir === newDir) throw new UsageError('the new path is the old one');
  if (newDir.startsWith(oldDir + path.sep)) return refuse(`${shown(to)} is inside ${shown(from)}; a folder cannot move into itself, so nothing was changed`);
  if (fs.existsSync(newDir) && !isFolder(newDir)) return refuse(`${shown(to)} is a file; rename moves a folder into a folder`);
  const placeOf = (at) => (at === oldDir || at.startsWith(oldDir + path.sep) ? path.join(newDir, path.relative(oldDir, at)) : at);
  const files = fs.readdirSync(oldDir, { withFileTypes: true, recursive: true }).filter((e) => !e.isDirectory()).map((e) => path.join(e.parentPath, e.name)).sort();
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} files under ${shown(from)}, more than ${MAX_DOCS}`);
  const rel = (file) => path.relative('.', file);
  const there = files.map(placeOf).filter((dest) => fs.lstatSync(dest, { throwIfNoEntry: false }));
  const blocked = there.find((dest) => !opts.force || isFolder(dest));
  if (blocked) return refuse(`${shown(rel(blocked))} is there already${isFolder(blocked) ? ' as a folder' : '; give --force to overwrite it'}, so nothing was changed`);

  const root = opts.root ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  // A file the move overwrites holds no link that stays; each doc in the folder is read even when the root leaves it out.
  const gone = new Set(there);
  const list = [...new Set([...jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)), ...files.filter((f) => /\.json$/i.test(f))])].filter((f) => !gone.has(f));
  const docs = await readDocs(list, io);
  const edits = rewriteMoves(docs, placeOf);
  const touched = edits.filter((e) => e.places.length > 0).map((e) => e.file);
  const why = unwritable(touched, docs, placeOf);
  if (why) return refuse(why);

  if (!opts.dryRun) {
    try {
      for (const file of files) moveFile(file, placeOf(file));
      for (const file of touched) fs.writeFileSync(placeOf(file), jsonText(docs.find((d) => d.file === file).doc));
      // The emptied folders go too, deepest first; one still holding a file (a .gitignore'd one git left) stays.
      const dirs = fs.readdirSync(oldDir, { withFileTypes: true, recursive: true }).filter((e) => e.isDirectory()).map((e) => path.join(e.parentPath, e.name));
      for (const dir of [...dirs.sort().reverse(), oldDir]) if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch (error) {
      return refuse(`cannot rename: ${writeWords(error)}`);
    }
  }
  const moves = files.map((f) => ({ from: rel(f), to: rel(placeOf(f)) }));
  const changed = edits.flatMap((e) => e.places.map((p) => ({ file: rel(e.after), ...p })));
  const dry = opts.dryRun ? ' (dry run)' : '';
  if (opts.json) io.stdout(jsonText({ moved: { from, to }, files: moves, changed }));
  else io.stdout([...moves.map((m) => `${shown(m.from)} -> ${shown(m.to)}${dry}\n`), ...changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`)].join(''));
  return 0;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  const title = opts.title;
  if (words.length === 2 && isFolder(words[0])) return moveFolder(words[0], words[1], opts, io);
  if (opts.force) throw new UsageError('--force moves a folder onto files that are there; a doc rename never overwrites');
  if (title !== undefined && title.trim() === '') throw new UsageError('--title needs words');
  if (words.length !== 2 && !(words.length === 1 && title !== undefined)) throw new UsageError('give the doc and its new path, a --title or both: rename <old.json> [<new.json>] [--title <title>]');
  const [from, to = from] = words;
  if (![from, to].every((f) => /\.json$/i.test(f))) throw new UsageError('both paths end in .json');
  const [oldAbs, newAbs] = [path.resolve(from), path.resolve(to)];
  const moving = oldAbs !== newAbs;
  if (!moving && title === undefined) throw new UsageError('the new path is the old one');
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  if (moving && fs.existsSync(newAbs)) return refuse(`${shown(to)} is there already; rename does not overwrite it`);
  const root = opts.root ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  const own = await loadDoc(from, io);
  if (own.failure) throw new UsageError(`${own.name}: ${own.failure.message}`);

  const list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  if (!list.includes(oldAbs)) list.push(oldAbs);
  const docs = await readDocs(list, io, new Map([[oldAbs, own]]));
  const afterOf = (file) => (file === oldAbs ? newAbs : file);
  // A [[wikilink]] names a doc by title or file name, so an old title two docs answer to names neither for sure.
  const oldTitle = isMap(own.doc) && typeof own.doc.title === 'string' ? own.doc.title.trim() : '';
  const twins = title === undefined || oldTitle === '' ? [] : wikiPages(docs).filter((p) => p.keys.has(oldTitle.toLowerCase()));
  if (twins.length > 1) return refuse(`[[${oldTitle}]] names ${twins.map((p) => shown(path.relative('.', p.file))).join(' and ')}, so its wikilinks cannot be told apart; nothing was changed`);

  const edits = moving ? rewriteLinks(docs, oldAbs, newAbs) : [];
  const changed = edits.flatMap((e) => e.places.map((p) => ({ file: path.relative('.', e.after), ...p })));
  const touched = new Set(edits.filter((e) => e.places.length > 0).map((e) => e.file));
  let retitled;
  // The title after the move, as rename_doc does it: the move left [[Old title]] links, and they resolve by the paths after it.
  if (title !== undefined) {
    const titled = retitle(docs.map(({ file, doc }) => ({ name: afterOf(file), doc })), docs.findIndex((d) => d.file === oldAbs), title);
    if (titled.bare) return refuse(`${shown(from)} is a bare list of blocks, which has no title to set`);
    if (titled.taken) return refuse(`${shown(title.trim())} is already the title or file name of ${shown(path.relative('.', titled.taken))}, so [[${title.trim()}]] would not name ${shown(from)}; nothing was changed`);
    retitled = { from: titled.from, to: titled.to };
    touched.add(oldAbs);
    for (const p of titled.places) {
      changed.push({ file: path.relative('.', p.name), path: p.path, from: p.from, to: p.to });
      touched.add(p.name === newAbs ? oldAbs : p.name);
    }
  }

  // Nothing is written until every rewritten doc validates and keeps its values.
  const why = unwritable(touched, docs, afterOf);
  if (why) return refuse(why);

  const dry = opts.dryRun ? ' (dry run)' : '';
  if (!opts.dryRun) {
    try {
      if (moving) {
        fs.mkdirSync(path.dirname(newAbs), { recursive: true });
        fs.copyFileSync(oldAbs, newAbs, fs.constants.COPYFILE_EXCL);
      }
      for (const file of touched) fs.writeFileSync(afterOf(file), jsonText(docs.find((d) => d.file === file).doc));
      if (moving) fs.unlinkSync(oldAbs);
    } catch (error) {
      return refuse(`cannot rename: ${writeWords(error)}`);
    }
  }
  if (opts.json) io.stdout(jsonText({ ...(moving ? { moved: { from, to } } : {}), ...(retitled ? { retitled } : {}), changed }));
  else {
    const head = [moving ? `${shown(from)} -> ${shown(to)}${dry}\n` : '', retitled ? `title: ${shown(retitled.from)} -> ${shown(retitled.to)}${dry}\n` : ''].join('');
    io.stdout(head + changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`).join(''));
  }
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

Notes linked by title break when the title changes. \`--title <title>\`,
with a new path or without one (\`rename notes/release.json --title "Launch
checklist"\`), gives the doc that title, and its first h1 too when it read
the old title, and rewrites each \`[[Old title]]\`, \`[[Old title#Heading]]\`
or \`[[Old title|words]]\` that names it, as \`links --check\` resolves one
(case and outer spaces ignored), to the new title, keeping the \`#Heading\`
and the words. It prints \`title: old -> new\` after the move line. An old
title that another doc has too, as its title or file name, is refused
naming both, as is a new title another doc has: the links could not be told
apart.

The root is the git top (the current folder outside git), or \`--root
<folder>\`, less the folders \`portable-doc.json\` excludes. \`--dry-run\`
prints the same lines and writes nothing; \`--json\` prints \`{ moved: { from,
to }, retitled: { from, to }, changed: [{ file, path, from, to }] }\`, \`moved\`
only on a move and \`retitled\` only with \`--title\`. A doc that would not validate
after the change, or whose rewrite would change a value as \`format\` sees
it, refuses the move and nothing is written (exit 2), and so does a new path
that is there already. It reads at most 10,000 docs, each at most 32 MiB,
and stops with a message past that; a \`.json\` file that is not a doc, such
as \`package.json\`, is skipped.`;
