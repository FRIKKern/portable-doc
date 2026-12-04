// SPDX-License-Identifier: Apache-2.0
// `portable-doc rename`: move a doc to a new path, or retitle it, and rewrite every link to it across a folder.

import { spawnSync } from 'node:child_process';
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
export const usage = `Usage: portable-doc rename <old.json> [<new.json>] [--title <title>] [--root <folder>] [--force] [--dry-run] [--json]

Moves the doc, refusing to overwrite a file, and rewrites, in every doc under the root, each
relative address to it (its #fragment kept, the path made relative to each linking doc) and each
[[wikilink]] that names it by file name; a [[wikilink]] by title is left, unless --title changes it.
The doc's own relative addresses are rewritten so they still name the same files from its new folder.
It prints the move and the new title, then one line per change: the file, the block path, old -> new.
Given a folder and its new path, it moves every file in it (git mv for a tracked one) to the same place
under the new folder, and rewrites in one pass each relative address into the folder, each one from a
moved doc to a file outside it, and one between moved docs only if it no longer reads right; wikilinks
are left. It prints one line per file moved, then per change. A folder cannot move into itself.
  --title <title>  give the doc this title (with or without a new path), and its first h1 when that
            reads the old title, and rewrite each [[Old title]], [[Old title#Heading]] or
            [[Old title|words]] that names it to the new title, the #Heading and words kept;
            it refuses an old title that is another doc's title or file name too, naming both,
            and a new title that is another doc's
  --root <folder>  the docs to rewrite (default: the git top, else the current folder),
            less those portable-doc.json's exclude globs leave out
  --force  with a folder, overwrite a file already at a moved file's new path (else it is refused)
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
  const pages = wikiPages(docs);
  const ownPage = pages.find((p) => p.file === oldAbs);
  const own = docs.find((d) => d.file === oldAbs)?.doc;
  const title = isMap(own) && typeof own.title === 'string' ? own.title.trim().toLowerCase() : '';
  const newBase = baseOf(newAbs);
  const named = (doc) => {
    const places = [];
    for (const w of wikilinks(blocksOf(doc))) {
      const cut = w.target.indexOf('#');
      const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
      if (page === '' || page.toLowerCase() === title || page.toLowerCase() !== ownPage.base) continue;
      if (wikiTarget(page, pages, undefined)?.page !== ownPage || newBase === page) continue;
      const next = newBase + (cut < 0 ? '' : w.target.slice(cut));
      places.push({ path: w.path, from: w.href, to: `[[${next}]]`, set: () => w.set(next) });
    }
    return places;
  };
  return relinkMoves(docs, (abs) => (abs === oldAbs ? newAbs : undefined), named);
}

/**
 * The address rewriting rename shares between a doc and a folder: `where(abs)` gives the path a file has after
 * the move, or undefined when it stays. Each relative address to a moved file, and each relative address in a
 * moved doc, is made relative again from where its doc is after the move; one that still names the same file
 * is left. `more(doc)` adds other places ({ path, from, to, set }). Gives the edits as rewriteLinks does,
 * each moved doc always.
 */
export function relinkMoves(docs, where, more = () => []) {
  const edits = [];
  for (const { file, doc } of docs) {
    const moving = where(file) !== undefined;
    const after = where(file) ?? file;
    const places = [];
    for (const a of addresses(blocksOf(doc))) {
      if (!isRelative(a.href)) continue;
      const at = path.resolve(path.dirname(file), target(a.href));
      const dest = where(at);
      if (dest === undefined && !moving) continue;
      const part = a.href.replace(/[?#][\s\S]*$/, '');
      const next = hrefTo(path.dirname(after), dest ?? at, part);
      const href = next === part ? null : moved(a.href, part, next);
      if (href !== null) places.push({ path: a.path, from: a.href, to: href, set: (h) => a.sets.forEach((s) => s(h)) });
    }
    for (const p of more(doc)) places.push(p);
    if (!places.length && !moving) continue;
    for (const p of places) p.set(p.to);
    edits.push({ file, after, doc, places: places.map(({ path: at, from, to }) => ({ path: at, from, to })) });
  }
  return edits;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  const title = opts.title;
  if (title !== undefined && title.trim() === '') throw new UsageError('--title needs words');
  if (words.length !== 2 && !(words.length === 1 && title !== undefined)) throw new UsageError('give the doc and its new path, a --title or both: rename <old.json> [<new.json>] [--title <title>]');
  const [from, to = from] = words;
  if (isFolder(from)) {
    if (title !== undefined || words.length !== 2) throw new UsageError('a folder takes its new path and no --title: rename <folder> <new folder>');
    return renameFolder(from, to, opts, io);
  }
  if (![from, to].every((f) => /\.json$/i.test(f))) throw new UsageError('both paths end in .json');
  const [oldAbs, newAbs] = [path.resolve(from), path.resolve(to)];
  const moving = oldAbs !== newAbs;
  if (!moving && title === undefined) throw new UsageError('the new path is the old one');
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  if (moving && fs.existsSync(newAbs)) return refuse(`${shown(to)} is there already; rename does not overwrite it`);
  const own = await loadDoc(from, io);
  if (own.failure) throw new UsageError(`${own.name}: ${own.failure.message}`);
  const docs = await rootDocs(opts.root, [oldAbs], io, new Map([[oldAbs, own]]));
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
  for (const file of touched) {
    const why = unsafe(file, afterOf(file), docs.find((d) => d.file === file).doc);
    if (why) return refuse(why);
  }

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

/** The docs under the root (--root, else the git top) and each of `more`: [{ file, doc }], files absolute; `known` holds docs read already. */
async function rootDocs(rootOpt, more, io, known = new Map()) {
  const root = rootOpt ?? gitTop();
  if (!isFolder(root)) throw new UsageError(`--root ${shown(root)} is not a folder`);
  const list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f));
  for (const file of more) if (!list.includes(file)) list.push(file);
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files under ${shown(root)}, more than ${MAX_DOCS}; give a smaller --root`);
  const docs = [];
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(path.relative('.', file))} is over 32 MiB; give a --root without it`);
    const input = known.get(file) ?? (await loadDoc(file, io));
    // A .json file that is not a doc (package.json, a bad one) holds no link to rewrite.
    if (!input.failure) docs.push({ file, doc: input.doc });
  }
  return docs;
}

/** Why a rewritten doc may not be written (it would not validate, or a value would change), else null. */
function unsafe(file, after, doc) {
  const name = path.relative('.', after);
  const result = validate(doc);
  if (!result.ok) return `${errorLine(shown(name), result.errors[0])}\nafter the rename it would not validate, so nothing was changed`;
  const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
  return lossy ? `${shown(name)}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was changed` : null;
}

/** Every file under `dir` (symlinks too, not followed), and its folders deepest first. */
function walk(dir, files = [], dirs = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(at, files, dirs);
    else files.push(at);
    if (files.length > MAX_DOCS) throw new UsageError(`more than ${MAX_DOCS} files under ${shown(dir)}; move a smaller folder`);
  }
  dirs.push(dir);
  return { files, dirs };
}

/** rename <folder> <new folder>: every file in it moved to the same place under the new folder, links in, out and within rewritten. */
async function renameFolder(from, to, opts, io) {
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  const [oldDir, newDir] = [path.resolve(from), path.resolve(to)];
  if (newDir === oldDir) throw new UsageError('the new path is the old one');
  if (newDir.startsWith(oldDir + path.sep)) return refuse(`${shown(to)} is inside ${shown(from)}; a folder cannot move into itself`);
  const where = (abs) => (abs === oldDir || abs.startsWith(oldDir + path.sep) ? newDir + abs.slice(oldDir.length) : undefined);
  if (fs.existsSync(newDir) && !isFolder(newDir)) return refuse(`${shown(to)} is a file, not a folder`);
  const { files, dirs } = walk(oldDir);
  const there = files.find((f) => fs.existsSync(where(f)));
  if (there && !opts.force) return refuse(`${shown(path.relative('.', where(there)))} is there already; rename does not overwrite it without --force`);

  const docs = await rootDocs(opts.root, files.filter((f) => /\.json$/i.test(f)), io);
  const edits = relinkMoves(docs, where).filter((e) => e.places.length > 0);
  for (const e of edits) {
    const why = unsafe(e.file, e.after, e.doc);
    if (why) return refuse(why);
  }
  const moves = files.map((f) => ({ from: path.relative('.', f), to: path.relative('.', where(f)) }));
  const changed = edits.flatMap((e) => e.places.map((p) => ({ file: path.relative('.', e.after), ...p })));

  const dry = opts.dryRun ? ' (dry run)' : '';
  if (!opts.dryRun) {
    // git mv keeps each tracked file's history; an untracked one is moved as a file.
    const listed = spawnSync('git', ['-C', oldDir, 'ls-files', '-z'], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', maxBuffer: 1 << 28 });
    const tracked = new Set(listed.status === 0 ? listed.stdout.split('\0').filter(Boolean).map((f) => path.resolve(oldDir, f)) : []);
    try {
      for (const file of files) {
        fs.mkdirSync(path.dirname(where(file)), { recursive: true });
        if (!tracked.has(file)) fs.renameSync(file, where(file));
        else {
          const near = (f) => path.relative(path.dirname(oldDir), f);
          const mv = spawnSync('git', ['mv', ...(opts.force ? ['-f'] : []), '--', near(file), near(where(file))], { cwd: path.dirname(oldDir), stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
          if (mv.status !== 0) throw new Error(`git mv ${path.relative('.', file)}: ${(mv.stderr || '').trim() || 'it failed'}`);
        }
      }
      for (const e of edits) fs.writeFileSync(e.after, jsonText(e.doc));
      for (const dir of dirs) if (isFolder(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch (error) {
      return refuse(`cannot rename: ${writeWords(error)}`);
    }
  }
  if (opts.json) io.stdout(jsonText({ moved: { from, to }, files: moves, changed }));
  else io.stdout(moves.map((m) => `${shown(m.from)} -> ${shown(m.to)}${dry}\n`).join('') + changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`).join(''));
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
as \`package.json\`, is skipped.

A folder moves the same way: \`rename guides/ handbook/guides/\` moves
every file in it, images too, to the same place under the new folder (with
\`git mv\` for a tracked file), and rewrites, in one pass, each relative
address into the folder, each one from a moved doc to a file outside it,
and one between moved docs only when it no longer reads right; wikilinks
are left. It prints one line per file moved, then per change, and \`--json\`
adds \`files: [{ from, to }]\`. A file already at a new path is refused
unless \`--force\`, and so is moving a folder into itself.`;
