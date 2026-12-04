// SPDX-License-Identifier: Apache-2.0
// `portable-doc archive`: move the docs nobody links to and nobody has committed to in a while into an archive
// folder, at the same path under it, with git mv, setting meta.archived and rewriting every link to them as rename
// does. Ages come from the last commit that touched each doc; git runs with no shell.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { globRegex, readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, jsonText, parseArgs, readUtf8, writeWords } from '../shared.js';
import { allLinks, wikiPages } from '../wikilinks.js';
import { shown } from '../words.js';
import { linkTarget } from './graph.js';
import { MAX_DOCS, MAX_DOC_BYTES, rewriteLinks } from './rename.js';

export const order = 8.62;
export const synopsis = '[folder] --unchanged-for <duration> [--to <folder>] [--include-linked] [--dry-run] [--json]';
export const summary = 'move docs nobody links to or has changed in a while into an archive folder, relinking them';
export const usage = `Usage: portable-doc archive [folder] --unchanged-for <duration> [--to <folder>] [--keep-linked | --include-linked] [--dry-run] [--json]

Moves each doc under the folder (default the current one) whose last git commit is at least the
duration old, and that no doc outside the archive links to, into the archive folder at the same
path under it, with git mv. It sets the moved doc's meta.archived to today and rewrites, in every
doc under the git top, each link to it as rename does. A doc with meta.pinned true, one matching
portable-doc.json's archive.keep globs, one never committed, one already in the archive and the
folder's index.json are never moved. It prints each move, then one line per link it rewrote.
  --unchanged-for <duration>  how long since the last commit, such as 180d, 26w, 6m or 1y (required)
  --to <folder>     the archive folder (default: archive in the folder)
  --keep-linked     leave a doc another doc outside the archive links to (the default)
  --include-linked  move it too; the links to it are rewritten
  --dry-run         list each candidate with its age in days and its inbound links; move nothing
  --json            print { candidates: [{ file, days, links }], moved: [{ from, to }],
                    changed: [{ file, path, from, to }] }, moved and changed empty with --dry-run
A doc that would not validate after the change, or whose rewrite would change a value, or a path
in the archive that is there already, refuses the run: nothing is moved.
Exit: 0 archived (or, with --dry-run, listed; none is fine), 2 usage error, not in a git checkout,
a refused run or an unwritable file.`;

export const flags = { '--unchanged-for': 'unchangedFor=', '--to': 'to=', '--keep-linked': 'keepLinked', '--include-linked': 'includeLinked', '--dry-run': 'dryRun', '--json': 'json' };

const DAY = 86_400_000;
const UNIT_DAYS = { d: 1, w: 7, m: 30, y: 365 };
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const under = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

// git's stdout as text, run in `cwd` with no shell; null when git fails or is not installed.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return null;
  }
}

/** The days a duration such as 180d, 26w, 6m or 1y stands for. */
export function durationDays(text) {
  const m = /^(\d{1,5})([dwmy])$/.exec(text);
  if (!m) throw new UsageError(`--unchanged-for ${shown(text)} is not a duration such as 180d, 26w, 6m or 1y`);
  return Number(m[1]) * UNIT_DAYS[m[2]];
}

/** Each file's last commit time in ms, absolute path → ms, for the files under `folder` in the checkout at `top`. */
function lastCommits(top, folder) {
  const out = git(['log', '--format=%x00%ct', '--name-only', '--', path.relative(top, folder) || '.'], top) ?? '';
  const times = new Map();
  let at = 0;
  for (const line of out.split('\n')) {
    if (line.startsWith('\0')) at = Number(line.slice(1)) * 1000;
    else if (line !== '' && !times.has(path.join(top, line))) times.set(path.join(top, line), at);
  }
  return times;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (words.length > 1) throw new UsageError('archive takes one folder');
  if (opts.unchangedFor === undefined) throw new UsageError('give --unchanged-for <duration>, such as 180d');
  if (opts.keepLinked && opts.includeLinked) throw new UsageError('give --keep-linked or --include-linked, not both');
  const days = durationDays(opts.unchangedFor);
  const given = words[0] ?? '.';
  if (given === '-') throw new UsageError('archive reads a folder; it does not read stdin');
  if (!isFolder(given)) throw new UsageError(`${shown(given)} is not a folder`);
  const refuse = (why) => (io.stderr(`${why}\n`), 2);
  const folder = fs.realpathSync(given);
  const top = git(['rev-parse', '--show-toplevel'], folder)?.trim();
  if (!top) return refuse(`${shown(given)} is not in a git checkout; archive reads each doc's last commit`);
  const toAbs = opts.to === undefined ? path.join(folder, 'archive') : path.resolve(opts.to);
  const archiveDir = fs.existsSync(toAbs) ? fs.realpathSync(toAbs) : toAbs;
  if (!under(top, archiveDir)) return refuse(`--to ${shown(opts.to)} is not in the git checkout at ${shown(top)}`);
  const here = fs.realpathSync(process.cwd());
  const rel = (file) => path.relative(here, file);

  const config = readConfig(folder);
  const keep = (config?.archive?.keep ?? []).map((g) => globRegex(g.replace(/^\.\//, '')));
  const kept = (file) => keep.some((g) => g.test(path.relative(config.dir, file).split(path.sep).join('/')));
  const list = jsonFiles(top, readConfig(top)).map((f) => path.resolve(f));
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} .json files under ${shown(top)}, more than ${MAX_DOCS}`);
  const docs = [];
  for (const file of list) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(rel(file))} is over 32 MiB`);
    const input = await loadDoc(file, io);
    // A .json file that is not a doc (package.json, a bad one) holds no link and is not archived.
    if (!input.failure) docs.push({ file, doc: input.doc });
  }

  // Inbound links from docs outside the archive, resolved as graph and the backlinks lens resolve them.
  const pages = wikiPages(docs);
  const byPath = new Map(docs.map(({ file }) => [file, file]));
  const inbound = new Map();
  for (const { file, doc } of docs) {
    if (under(archiveDir, file)) continue;
    for (const l of allLinks(blocksOf(doc))) {
      const to = linkTarget(l, file, byPath, pages);
      if (to !== undefined && to !== file) inbound.set(to, (inbound.get(to) ?? 0) + 1);
    }
  }

  const now = Date.now();
  const times = lastCommits(top, folder);
  const candidates = [];
  for (const { file, doc } of docs) {
    const at = times.get(file);
    if (!under(folder, file) || under(archiveDir, file) || at === undefined || now - at < days * DAY) continue;
    if (file === path.join(folder, 'index.json') || !isMap(doc) || (isMap(doc.meta) && doc.meta.pinned === true) || kept(file)) continue;
    const links = inbound.get(file) ?? 0;
    if (links > 0 && !opts.includeLinked) continue;
    candidates.push({ file, days: Math.floor((now - at) / DAY), links });
  }

  const moves = candidates.map((c) => ({ from: c.file, to: path.join(archiveDir, path.relative(folder, c.file)) }));
  const changed = [];
  const touched = new Map();
  const origin = new Map(docs.map((d) => [d.doc, d.file]));
  if (!opts.dryRun) {
    const today = new Date(now).toISOString().slice(0, 10);
    for (const m of moves) {
      if (fs.existsSync(m.to)) return refuse(`${shown(rel(m.to))} is there already; archive does not overwrite it, so nothing was moved`);
      const entry = docs.find((d) => d.file === m.from);
      for (const e of rewriteLinks(docs, m.from, m.to)) {
        touched.set(e.doc, e.after);
        for (const p of e.places) changed.push({ file: rel(e.after), ...p });
      }
      entry.file = m.to;
      entry.doc.meta = { ...(isMap(entry.doc.meta) ? entry.doc.meta : {}), archived: today };
    }
    // Nothing is moved until every rewritten doc validates and keeps its values.
    for (const [doc, after] of touched) {
      const result = validate(doc);
      if (!result.ok) return refuse(`${errorLine(shown(rel(after)), result.errors[0])}\nafter archiving it would not validate, so nothing was moved`);
      const lossy = lossyAt(readUtf8(origin.get(doc)).replace(/^\uFEFF/, ''));
      if (lossy) return refuse(`${shown(rel(origin.get(doc)))}: a rewrite would change a value at line ${lossy.line}, column ${lossy.column}, so nothing was moved`);
    }
    try {
      for (const m of moves) {
        fs.mkdirSync(path.dirname(m.to), { recursive: true });
        if (git(['mv', '-k', '--', m.from, m.to], top) === null || !fs.existsSync(m.to)) throw new Error(`git mv could not move ${shown(rel(m.from))}`);
      }
      for (const [doc, after] of touched) fs.writeFileSync(after, jsonText(doc));
    } catch (error) {
      return refuse(`cannot archive: ${error.code ? writeWords(error) : error.message}`);
    }
  }

  const listed = candidates.map((c) => ({ file: rel(c.file), days: c.days, links: c.links }));
  const moved = opts.dryRun ? [] : moves.map((m) => ({ from: rel(m.from), to: rel(m.to) }));
  if (opts.json) io.stdout(jsonText({ candidates: listed, moved, changed }));
  else if (opts.dryRun) io.stdout(listed.map((c) => `${shown(c.file)}: unchanged ${c.days} days, ${c.links} ${c.links === 1 ? 'link' : 'links'} in\n`).join('') || 'no doc to archive\n');
  else {
    const lines = [...moved.map((m) => `${shown(m.from)} -> ${shown(m.to)}\n`), ...changed.map((c) => `${shown(c.file)}: ${shown(c.path)}: ${shown(c.from)} -> ${shown(c.to)}\n`)];
    io.stdout(lines.join('') || 'no doc to archive\n');
  }
  return 0;
}

export const readme = `## Archive

\`\`\`console
$ npx portable-doc archive docs --unchanged-for 180d --dry-run
docs/projects/2024-launch.json: unchanged 412 days, 0 links in
$ npx portable-doc archive docs --unchanged-for 180d
docs/projects/2024-launch.json -> docs/archive/projects/2024-launch.json
\`\`\`

Docs folders fill with pages from old projects that nobody reads, links to
or updates, and they crowd search and reports. \`archive\` moves each doc
under the folder whose last git commit is at least \`--unchanged-for\` old
(\`180d\`, \`26w\`, \`6m\` or \`1y\`) and that no doc outside the archive links
to, by address or \`[[wikilink]]\`, into the archive folder (\`--to\`, default
\`archive\` in the folder) at the same path, with \`git mv\`. Each moved doc
gets \`meta.archived\` set to today, and every link to it across the git
checkout is rewritten as \`rename\` rewrites it. \`--include-linked\` moves
linked docs too.

A doc with \`meta.pinned: true\`, one matching \`portable-doc.json\`'s
\`archive.keep\` globs (such as \`["policies/**"]\`), one never committed,
one already in the archive and the folder's \`index.json\` stay where they
are. \`--dry-run\` lists each candidate with its age in days and its inbound
links and moves nothing; \`--json\` prints \`{ candidates, moved, changed }\`.
Outside a git checkout it stops (exit 2), as it does when a doc would not
validate after the change or its archive path is taken: nothing is moved.`;
