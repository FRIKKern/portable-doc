// SPDX-License-Identifier: Apache-2.0
// `portable-doc anchors`: the #anchors a doc answers to (heading anchors and block ids), and with
// --since <ref> the ones a git commit's version had that the working tree has lost, and with --unused
// the ones no doc among them links to.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { anchors as headingAnchors } from '../anchors.js';
import { unusedAnchors } from '../anchors-unused.js';
import { eachBlock } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, distance, isNote, isRenderable, jsonText, parseArgs, parseDoc, readWords, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { outline } from './outline.js';
import { MAX_DOC_BYTES } from './rename.js';

export const order = 7.05;
export const synopsis = '<file-or-folder>...';
export const summary = 'list the #anchors a doc answers to, the ones nothing links to, or the ones lost since a git commit';
export const usage = `Usage: portable-doc anchors <file-or-folder>... [--since <ref>] [--json] [--check]
       portable-doc anchors <file-or-folder>... --unused [--ignore-toc] [--min-level N] [--json]

Each doc's heading anchors (as render --heading-ids writes them) and block ids, the names a
#link can reach. A folder stands for every .json doc and .md or .markdown note under it.
  --since <ref>  read each doc at that git commit and name every anchor or id it had that is gone
             now, with its heading text then and the likely new anchor; a doc deleted since then
             loses all of its anchors. A doc renamed since then (git's rename detection, as
             git mv gives) is compared under its new name. At most 10,000 docs.
  --unused   list the heading anchors and block ids no doc given links to: a #name in the doc
             itself, a relative file.json#name, a [[Doc#Heading]] wikilink (each as links --check
             resolves it) or a toc block's items. Grouped by doc, top-level headings first, block
             ids last. Each doc at most 32 MiB.
  --ignore-toc   with --unused, a toc block's items are not counted as links
  --min-level N  with --unused, leave out headings above level N (2 leaves out h1s); block ids stay
  --json     print a list of { file, anchors: [{ anchor, heading }] }; with --since
             { file, removed: [{ anchor, was, closest }] } per doc that lost any, deleted: true for a deleted doc;
             with --unused { file, unused: [{ anchor, text, level }] } per doc with any, text and level null for a block id
  --check    with --since, exit 1 when any anchor was removed
Exit: 0 listed or nothing removed, 1 an anchor was removed under --check, 2 usage error, unreadable file, bad JSON, not a doc, not in a git repository or no such commit.`;

export const flags = { '--since': 'since=', '--json': 'json', '--check': 'check', '--unused': 'unused', '--ignore-toc': 'ignoreToc', '--min-level': 'minLevel=' };

export const MAX_DOCS = 10000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Every name a #link can reach in `doc`, in order: Map name → { heading (its text, or null for a block id), path, type, level (null for a block id) }. */
export function namesOf(doc) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const out = new Map(headingAnchors(heads).map((a, i) => [a, { heading: heads[i].text, path: heads[i].path, type: 'heading', level: heads[i].level }]));
  eachBlock(blocks, (b, at) => {
    if (typeof b.id === 'string' && b.id.trim() !== '' && !out.has(b.id)) out.set(b.id, { heading: null, path: at, type: String(b.type), level: null });
  });
  return out;
}

// Edit-distance cells one doc's likely-new-anchor guesses may cost: past it a removed anchor is still
// named, with closest null unless a new heading took its place. A doc of thousands of renamed long
// headings would otherwise cost hours (each guess is length x length per name compared).
export const MAX_GUESS_WORK = 10_000_000;

/** The anchor `name` (gone from `now`) most likely became: a new heading at its place, else a close new name, else a near one. */
function likely(name, then, now, ctx) {
  const was = then.get(name);
  const same = was.heading !== null && ctx.atPath.get(was.path);
  if (same) return same;
  const near = (n) => {
    ctx.work -= name.length * n.length;
    return ctx.work >= 0;
  };
  let best;
  let score = 0.5;
  for (const n of ctx.added) {
    if (!near(n)) return null;
    const s = distance(name, n) / Math.max(name.length, n.length);
    if (s < score) [best, score] = [n, s];
  }
  if (best !== undefined) return best;
  const names = [...now.keys()];
  for (const n of names) if (!near(n)) return null;
  return closest(name, names) ?? null;
}

/** What `then` had that `now` has not: [{ anchor, was, closest }]. */
export function removedSince(then, now) {
  const added = [...now.keys()].filter((n) => !then.has(n));
  const atPath = new Map();
  for (const n of added) if (now.get(n).heading !== null && !atPath.has(now.get(n).path)) atPath.set(now.get(n).path, n);
  const ctx = { added, atPath, work: MAX_GUESS_WORK };
  return [...then.keys()].filter((n) => !now.has(n)).map((n) => ({ anchor: n, was: then.get(n).heading, closest: likely(n, then, now, ctx) }));
}

// git's stdout as bytes, run without a shell in `cwd`; null when it fails.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The repository the first input sits in, the commit `ref` names and what changed since: { top, commit, renamed, deleted } or { error }. */
function since(ref, first) {
  const dir = isFolder(first) ? path.resolve(first) : path.dirname(path.resolve(first));
  const top = git(['rev-parse', '--show-toplevel'], dir)?.toString('utf8').replace(/\n$/, '');
  if (!top) return { error: 'not in a git repository, so --since has no commit to read' };
  const commit = ref.startsWith('-') ? null : git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], top)?.toString().trim();
  if (!commit) return { error: `--since ${shown(ref)}: no such commit in this repository` };
  const fields = (git(['diff', '-z', '--name-status', '-M', commit, '--'], top)?.toString('utf8') ?? '').split('\0');
  const renamed = new Map();
  const deleted = [];
  for (let i = 0; i < fields.length - 1; ) {
    const status = fields[i];
    if (/^[RC]/.test(status)) {
      if (status[0] === 'R') renamed.set(fields[i + 2], fields[i + 1]);
      i += 3;
    } else {
      if (status === 'D') deleted.push(fields[i + 1]);
      i += 2;
    }
  }
  return { top: fs.realpathSync(top), commit, renamed, deleted };
}

/** A path from the top of the repository, / between folders. */
const real = (file) => {
  try {
    return fs.realpathSync(path.resolve(file));
  } catch {
    return path.resolve(file);
  }
};
const fromTop = (top, file) => path.relative(top, real(file)).split(path.sep).join('/');

/** The doc at `commit` under `rel`: { doc }, {} when the commit holds no file there, or { failure }. */
async function docAt(top, commit, rel) {
  const bytes = git(['cat-file', 'blob', `${commit}:${rel}`], top);
  if (!bytes) return {};
  let text;
  try {
    text = utf8Text(bytes).replace(/^﻿/, '');
  } catch (error) {
    return { failure: readWords(error) };
  }
  if (isNote(rel)) return { doc: (await import('./import.js')).convert(text).doc };
  const parsed = parseDoc(rel, text);
  if (parsed.failure) return { failure: parsed.failure.message };
  return isRenderable(parsed.doc) ? { doc: parsed.doc } : { failure: 'not a doc' };
}

const isDocPath = (p) => /\.(?:json|md|markdown)$/i.test(p) && path.posix.basename(p) !== 'portable-doc.json';

/** --unused: every doc read, then the anchors none of them links to, by doc. */
async function unused(files, io, { json, ignoreToc, minLevel }) {
  let failed = false;
  const docs = [];
  for (const file of files) {
    const big = fs.existsSync(file) && fs.statSync(file).isFile() && fs.statSync(file).size > MAX_DOC_BYTES;
    const input = big ? { name: shown(file), failure: { message: 'over 32 MiB, too large to read for --unused' } } : await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file, name: input.name, doc: input.doc, names: namesOf(input.doc) });
  }
  const listed = unusedAnchors(docs, { ignoreToc, minLevel });
  const what = (u) => (u.level === null ? '(block id)' : `${shown(u.text)} (h${u.level})`);
  if (json) io.stdout(jsonText(listed));
  else if (!listed.length) io.stdout(`no unused anchors in ${docs.length} ${docs.length === 1 ? 'doc' : 'docs'}\n`);
  else io.stdout(listed.map((d) => `${d.file}:\n${d.unused.map((u) => `  #${shown(u.anchor)}  ${what(u)}\n`).join('')}`).join(''));
  return failed ? 2 : 0;
}

export async function run(args, io) {
  const { files: inputs, opts } = parseArgs(flags, args);
  if (!inputs.length) throw new UsageError('give a file or folder');
  if (inputs.includes('-')) throw new UsageError('anchors reads files, not stdin');
  if (opts.check && opts.since === undefined) throw new UsageError('--check goes with --since <ref>');
  if (opts.unused && opts.since !== undefined) throw new UsageError('--unused and --since cannot be used together');
  for (const [flag, on] of [['--ignore-toc', opts.ignoreToc], ['--min-level', opts.minLevel !== undefined]]) if (on && !opts.unused) throw new UsageError(`${flag} works only with --unused`);
  const minLevel = opts.minLevel === undefined ? 1 : Number(opts.minLevel);
  if (!/^[1-6]$/.test(String(opts.minLevel ?? 1))) throw new UsageError(`--min-level ${shown(opts.minLevel)} is not a heading level from 1 to 6`);
  const files = inputs.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  if (opts.unused) return unused(files, io, { json: opts.json, ignoreToc: opts.ignoreToc, minLevel });
  const repo = opts.since === undefined ? null : since(opts.since, inputs[0]);
  if (repo?.error) {
    io.stderr(`${repo.error}\n`);
    return 2;
  }
  let failed = false;
  const listed = [];
  for (const file of files) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const now = namesOf(input.doc);
    if (!repo) {
      listed.push({ file: input.name, anchors: [...now].map(([anchor, n]) => ({ anchor, heading: n.heading, type: n.type })) });
      continue;
    }
    const rel = fromTop(repo.top, file);
    const old = await docAt(repo.top, repo.commit, repo.renamed.get(rel) ?? rel);
    if (old.failure) {
      failed = true;
      io.stderr(`${input.name}@${shown(opts.since)}: ${old.failure}\n`);
    } else if (old.doc) {
      const removed = removedSince(namesOf(old.doc), now);
      if (removed.length) listed.push({ file: input.name, removed });
    }
  }
  if (repo) {
    const scope = inputs.map((f) => ({ rel: fromTop(repo.top, f), folder: isFolder(f) }));
    const inScope = (p) => scope.some((s) => (s.folder ? s.rel === '' || p.startsWith(`${s.rel}/`) : p === s.rel));
    for (const rel of repo.deleted.filter((p) => isDocPath(p) && inScope(p))) {
      const old = await docAt(repo.top, repo.commit, rel);
      const removed = old.doc ? removedSince(namesOf(old.doc), new Map()) : [];
      listed.push({ file: shown(path.relative(process.cwd(), path.join(repo.top, rel))), deleted: true, removed });
    }
  }
  if (opts.json) io.stdout(jsonText(listed.map((d) => (d.anchors ? { file: d.file, anchors: d.anchors.map(({ anchor, heading }) => ({ anchor, heading })) } : d))));
  else if (!repo) io.stdout(listed.map((d) => `${d.file}:${d.anchors.length ? '' : ' no anchors'}\n${d.anchors.map((a) => `  #${shown(a.anchor)}  ${a.heading === null ? `(${shown(a.type)})` : shown(a.heading)}\n`).join('')}`).join(''));
  else if (!listed.length) io.stdout(`no anchor removed since ${shown(opts.since)} in ${files.length} ${files.length === 1 ? 'doc' : 'docs'}\n`);
  else {
    const line = (d, r) => `${d.file}: #${shown(r.anchor)} removed${r.was === null ? '' : ` (was "${shown(r.was)}")`}${r.closest ? `, likely now #${shown(r.closest)}` : ''}\n`;
    io.stdout(listed.map((d) => (d.deleted ? `${d.file}: deleted since ${shown(opts.since)}\n` : '') + d.removed.map((r) => line(d, r)).join('')).join(''));
  }
  if (failed) return 2;
  return opts.check && listed.length ? 1 : 0;
}

export const readme = `## Anchors

\`\`\`console
$ npx portable-doc anchors guide.json
guide.json:
  #guide  Guide
  #setup  Setup
  #install  Install
  #p1  (paragraph)
$ npx portable-doc anchors docs/ --unused
docs/guide.json:
  #limits  Limits (h2)
  #p4  (block id)
$ npx portable-doc anchors docs/ --since main --check
docs/guide.json: #install removed (was "Install"), likely now #installation
docs/guide.json: #intro removed
\`\`\`

\`anchors\` lists the names a \`#link\` can reach in each doc: its heading
anchors, as \`render --heading-ids\` writes them, and its block ids. A folder
stands for every doc and Markdown note under it. Docs are linked from other
sites, chat and bookmarks by \`#anchor\`, and renaming a heading breaks those
links without a sound; \`--since <ref>\` reads each doc at that git commit and
names every anchor or id it had that is gone now, with the heading's text then
and the likely new anchor (a new heading in its place, else a close new name).
A doc deleted since then is named with all of its anchors, and a doc renamed
since then (\`git mv\`, or git's rename detection) is compared under its new
name. \`--check\` exits 1 when any anchor was removed, for a docs site's CI;
\`--json\` prints \`{ file, removed: [{ anchor, was, closest }] }\` for each doc
that lost any (\`deleted: true\` for a deleted one), or without \`--since\`
\`{ file, anchors: [{ anchor, heading }] }\`. git runs without a shell. At most
10,000 docs at once. Exit 2 outside a git repository or for a ref that is not a
commit.

A docs folder grows sections that no other doc links to, reached only by
scrolling. \`--unused\` lists each heading anchor and block id that nothing in
the docs given links to: a \`#name\` in the doc itself, a relative
\`file.json#name\` from another doc, a \`[[Doc#Heading]]\` wikilink (each resolved
as \`links --check\` resolves it) or an item of a toc block. They are grouped by
doc, top-level headings first and block ids last. \`--ignore-toc\` stops counting
toc blocks, so a section only the contents reaches is listed too; \`--min-level
2\` leaves out h1s. \`--json\` prints \`{ file, unused: [{ anchor, text, level }] }\`
for each doc with any (\`text\` and \`level\` null for a block id). Each doc at
most 32 MiB.`;
