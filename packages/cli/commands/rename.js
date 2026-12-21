// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename`: move a doc to a new path, or retitle it, and rewrite every link to it across a folder.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { folderMoves, moveFiles, within } from '../rename-folder.js';
import { numberPlan } from '../rename-number.js';
import { retitle } from '../rename-title.js';
import { UsageError, errorLine, jsonText, number, parseArgs, readUtf8, writeWords } from '../shared.js';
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
export const usage = `Usage: portable-doc rename <old.json> [<new.json>] [--title <title>] [--root <folder>] [--dry-run] [--force] [--json]
       [<folder> --number [--width N]]

Moves the doc, refusing to overwrite a file, and rewrites, in every doc under the root, each
relative address to it (its #fragment kept, the path made relative to each linking doc) and each
[[wikilink]] that names it by file name; a [[wikilink]] by title is left, unless --title changes it.
The doc's own relative addresses are rewritten so they still name the same files from its new folder.
It prints the move and the new title, then one line per change: the file, the block path, old -> new.
Given a folder and its new path, it moves each doc under the folder, and each file under it a doc links
(an image), to the same place under the new path, with git mv where git tracks the file, and rewrites in one
pass each address into, out of and within the folder; each moved file gets a line. A [[wikilink]] is left,
as no file name changes. A new path inside the folder is refused, as is a file already at a new path.
  --title <title>  give the doc this title (with or without a new path), and its first h1 when that
            reads the old title, and rewrite each [[Old title]], [[Old title#Heading]] or
            [[Old title|words]] that names it to the new title, the #Heading and any alias kept;
            it refuses an old title that is another doc's title or file name too, naming both,
            and a new title that is another doc's
  --root <folder>  the docs to rewrite (default: the git top, else the current folder),
            less those portable-doc.json's exclude globs leave out
  --dry-run  print what would change; move and write nothing
  --force   with a folder, overwrite the files already at the new paths
  --number  given one folder, rename each doc right in it (but index.json), and each subfolder whose name
            starts with a number, to 01-, 02-, ... in reading order, keeping the rest of each name: first as
            the folder's index.json links them, then by their old number, then the unnumbered docs by title.
            Moves are ordered so none lands on a name still in use, and links are rewritten as for a move,
            [[wikilinks]] by file name too
  --width N  with --number, at least this many digits (default 2, at most 6)
  --json    print { moved: { from, to }, retitled: { from, to }, changed: [{ file, path, from, to }] },
            moved only on a move and retitled only with --title; a folder or --number adds files: [{ from, to }]
A doc that would not validate after the change, or whose rewrite would change a value, refuses the
move: nothing is written. At most ${MAX_DOCS} docs are read, each at most 32 MiB, else it stops.
Exit: 0 renamed (or, with --dry-run, would be), 2 usage error, a refused rename or an unwritable file.`;

export const flags = { '--root': 'root=', '--title': 'title=', '--dry-run': 'dryRun', '--force': 'force', '--json': 'json', '--number': 'number', '--width': 'width=' };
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
 * Rewrites in place, in `docs` ([{ file, doc }], files absolute), each relative address for `moves` (a Map of
 * old absolute path to new, docs and other files alike): an address to a moved file names its new path, and a
 * moved doc's own addresses still name the same files from its new folder, its #fragment kept. `more(doc)`
 * adds places of its own. Gives [{ file, after, doc, places: [{ path, from, to }] }]: each doc it rewrote, and
 * each moved doc always, `after` its path after the move. One pass, so a link between two moved docs is
 * rewritten only when their relative place changed.
 */
export function rewriteMoves(docs, moves, more = () => []) {
  const edits = [];
  for (const { file, doc } of docs) {
    const after = moves.get(file) ?? file;
    const places = [];
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      const dest = moves.get(at) ?? at;
      if (dest === at && after === file) continue;
      const part = a.href.replace(/[?#][\s\S]*$/, '');
      const next = hrefTo(path.dirname(after), dest, part);
      const href = next === part ? null : moved(a.href, part, next);
      if (href !== null) places.push({ path: a.path, from: a.href, to: href, set: (h) => a.sets.forEach((s) => s(h)) });
    }
    for (const p of more(doc)) places.push(p);
    if (!places.length && after === file) continue;
    for (const p of places) p.set(p.to);
    edits.push({ file, after, doc, places: places.map(({ path: at, from, to }) => ({ path: at, from, to })) });
  }
  return edits;
}

/**
 * rewriteMoves for the move of one doc, `oldAbs` to `newAbs`, and each [[wikilink]] naming it by file name.
 * The MCP rename_doc tool and the LSP file rename share it.
 */
export const rewriteLinks = (docs, oldAbs, newAbs) => rewriteRenames(docs, new Map([[oldAbs, newAbs]]));

/** rewriteMoves for `moves`, and each [[wikilink]] naming a moved doc by a file name the move changes. */
export function rewriteRenames(docs, moves) {
  const pages = wikiPages(docs);
  const byFile = new Map(docs.map((d) => [d.file, d.doc]));
  const renamed = new Map();
  for (const ownPage of pages) {
    if (!moves.has(ownPage.file)) continue;
    const own = byFile.get(ownPage.file);
    const title = isMap(own) && typeof own.title === 'string' ? own.title.trim().toLowerCase() : '';
    renamed.set(ownPage.base, (renamed.get(ownPage.base) ?? []).concat({ ownPage, title, newBase: baseOf(moves.get(ownPage.file)) }));
  }
  const wikis = (doc) => {
    const places = [];
    for (const w of wikilinks(blocksOf(doc))) {
      const cut = w.target.indexOf('#');
      const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
      for (const { ownPage, title, newBase } of renamed.get(page.toLowerCase()) ?? []) {
        if (page === '' || page.toLowerCase() === title) continue;
        if (wikiTarget(page, pages, undefined)?.page !== ownPage || newBase === page) continue;
        const next = newBase + (cut < 0 ? '' : w.target.slice(cut));
        places.push({ path: w.path, from: w.href, to: `[[${next}]]`, set: () => w.set(next) });
      }
    }
    return places;
  };
  return rewriteMoves(docs, moves, wikis);
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  const title = opts.title;
  const numbering = opts.number === true;
  const width = number('--width', opts.width, { max: 6, fallback: 2 });
  if (opts.width !== undefined && !numbering) throw new UsageError('--width is for --number');
  if (numbering && (words.length !== 1 || !isFolder(words[0]))) throw new UsageError('--number takes one folder: rename <folder> --number');
  if (numbering && (title !== undefined || opts.force)) throw new UsageError('--number renames a folder\'s docs; give --title and --force without it');
  if (title !== undefined && title.trim() === '') throw new UsageError('--title needs words');
  if (!numbering && words.length !== 2 && !(words.length === 1 && title !== undefined)) throw new UsageError('give the doc and its new path, a --title or both: rename <old.json> [<new.json>] [--title <title>]');
  const [from, to = from] = words;
  const folder = (words.length === 2 || numbering) && isFolder(from);
  if (folder && title !== undefined) throw new UsageError('--title retitles one doc, not a folder');
  if (!folder && opts.force) throw new UsageError('--force is for moving a folder');
  if (!folder && ![from, to].every((f) => /\.json$/i.test(f))) throw new UsageError('both paths end in .json, or the first is a folder');
  const [oldAbs, newAbs] = [path.resolve(from), path.resolve(to)];
  const moving = oldAbs !== newAbs || numbering;
  if (!moving && title === undefined) throw new UsageError('the new path is the old one');
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  if (folder && !numbering && within(oldAbs, newAbs)) return refuse(`${shown(to)} is inside ${shown(from)}; a folder cannot move into itself`);
  if (!folder && moving && fs.existsSync(newAbs)) return refuse(`${shown(to)} is there already; rename does not overwrite it`);
  const root = opts.root ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  const own = folder ? null : await loadDoc(from, io);
  if (own?.failure) throw new UsageError(`${own.name}: ${own.failure.message}`);

  const config = readConfig(root);
  const list = jsonFiles(root, config).map((f) => path.resolve(f));
  // A folder's docs move even when they lie outside the root or its exclude globs leave them out.
  const listed = new Set(list);
  for (const file of folder ? jsonFiles(oldAbs, config).map((f) => path.resolve(f)) : [oldAbs]) if (!listed.has(file)) list.push(file);
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files under ${shown(root)}, more than ${MAX_DOCS}; give a smaller --root`);
  const docs = [];
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(path.relative('.', file))} is over 32 MiB; give a --root without it`);
    const input = file === oldAbs ? own : await loadDoc(file, io);
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (!input.failure) docs.push({ file, doc: input.doc });
  }
  const plan = numbering ? numberPlan(docs, oldAbs, width) : null;
  const moves = plan ? plan.moves : folder ? folderMoves(docs, oldAbs, newAbs) : new Map([[oldAbs, newAbs]]);
  const afterOf = (file) => moves.get(file) ?? file;
  const taken = plan ? plan.taken : folder && !opts.force ? Array.from(moves.values()).find((file) => fs.existsSync(file)) : undefined;
  if (taken) return refuse(`${shown(path.relative('.', taken))} is there already; rename does not overwrite it without --force`);
  // A [[wikilink]] names a doc by title or file name, so an old title two docs answer to names neither for sure.
  const oldTitle = isMap(own?.doc) && typeof own.doc.title === 'string' ? own.doc.title.trim() : '';
  const twins = title === undefined || oldTitle === '' ? [] : wikiPages(docs).filter((p) => p.keys.has(oldTitle.toLowerCase()));
  if (twins.length > 1) return refuse(`[[${oldTitle}]] names ${twins.map((p) => shown(path.relative('.', p.file))).join(' and ')}, so its wikilinks cannot be told apart; nothing was changed`);

  // A folder keeps each file name, so a [[wikilink]] still names its doc and only addresses change.
  // --number changes file names, so a [[wikilink]] by file name follows it.
  const edits = !moving ? [] : numbering ? rewriteRenames(docs, moves) : folder ? rewriteMoves(docs, moves) : rewriteLinks(docs, oldAbs, newAbs);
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
  for (const file of touched) {
    const name = path.relative('.', afterOf(file));
    const result = validate(docs.find((d) => d.file === file).doc);
    if (!result.ok) return refuse(`${errorLine(shown(name), result.errors[0])}\nafter the rename it would not validate, so nothing was changed`);
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) return refuse(`${shown(name)}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was changed`);
  }

  const dry = opts.dryRun ? ' (dry run)' : '';
  if (!opts.dryRun) {
    try {
      if (plan) moveFiles(plan.steps, oldAbs, oldAbs, false, plan.emptied);
      else if (folder) moveFiles(moves, oldAbs, newAbs, opts.force);
      else if (moving) {
        fs.mkdirSync(path.dirname(newAbs), { recursive: true });
        fs.copyFileSync(oldAbs, newAbs, fs.constants.COPYFILE_EXCL);
      }
      for (const file of touched) fs.writeFileSync(afterOf(file), jsonText(docs.find((d) => d.file === file).doc));
      if (moving && !folder) fs.unlinkSync(oldAbs);
    } catch (error) {
      return refuse(`cannot rename: ${writeWords(error)}`);
    }
  }
  const files = folder ? Array.from(moves, ([a, b]) => ({ from: path.relative('.', a), to: path.relative('.', b) })) : [];
  if (opts.json) io.stdout(jsonText({ ...(moving && !numbering ? { moved: { from, to } } : {}), ...(folder ? { files } : {}), ...(retitled ? { retitled } : {}), changed }));
  else {
    const head = [numbering ? `${shown(from)}: ${files.length ? `${files.length} files renumbered` : 'already numbered in reading order'}${dry}\n` : moving ? `${shown(from)} -> ${shown(to)}${dry}\n` : '', retitled ? `title: ${shown(retitled.from)} -> ${shown(retitled.to)}${dry}\n` : ''].join('');
    const moveLines = files.map((f) => `  ${shown(f.from)} -> ${shown(f.to)}\n`).join('');
    io.stdout(head + moveLines + changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`).join(''));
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

Reorganising a tree moves whole folders. Given a folder and its new path
(\`rename guides handbook/guides\`), \`rename\` moves each doc under the
folder, and each file under it that a doc links, such as an image, to the
same place under the new path, with \`git mv\` where git tracks the file. In
one pass it rewrites each address into the folder from outside, each address
from a moved doc to a file outside, and an address between moved docs only
if their places changed. Wikilinks stay, as no file name changes. It prints
a line per moved file before the rewritten addresses; \`--json\` adds
\`files: [{ from, to }]\`. A new path inside the folder is refused, and so is
a file already at a new path, unless \`--force\`.

Docs ordered by name prefixes (\`01-intro.json\`, \`02-setup.json\`) need
every later file renamed, and its links fixed, when one is inserted.
\`rename <folder> --number\` renames each doc right in the folder (not
\`index.json\`), and each subfolder whose name starts with a number, to
\`01-\`, \`02-\` and on in reading order, keeping the rest of each name:
first in the order the folder's \`index.json\` links them, then by their old
number, then the unnumbered docs by title. \`--width 3\` gives \`001-\`. The
moves are ordered so none lands on a name still in use (two docs swapping
names go by a spare name), use \`git mv\` where git tracks the file, and
rewrite every address and file-name \`[[wikilink]]\` to a renamed doc as a
move does. A name it would take that another file holds is refused.
\`--dry-run\` prints the renames and rewrites and writes nothing.

Notes linked by title break when the title changes. \`--title <title>\`,
with a new path or without one (\`rename notes/release.json --title "Launch
checklist"\`), gives the doc that title, and its first h1 too when it read
the old title, and rewrites each \`[[Old title]]\`, \`[[Old title#Heading]]\`
or \`[[Old title|words]]\` that names it, as \`links --check\` resolves one
(case and outer spaces ignored), to the new title, keeping the \`#Heading\`
and any stored alias. Plain links display the new title. Markdown import
treats \`[[Plan|Plan]]\` as \`[[Plan]]\`, so both follow a title change.
It prints \`title: old -> new\` after the move line. An old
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
