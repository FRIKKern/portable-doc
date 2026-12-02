// SPDX-License-Identifier: Apache-2.0
// `portable-doc anchors`: each doc's heading anchors and block ids, the names a #link can reach; with
// --since <ref>, each one a doc held at that git commit and holds no more, so published links do not break unnoticed.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { anchors } from '../anchors.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, distance, isRenderable, jsonText, parseArgs, parseDoc, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock, outline } from './outline.js';

export const order = 7.15;
export const synopsis = '<file or folder...> [--since ref] [--check]';
export const summary = "list a doc's heading anchors and block ids, or those removed since a git commit";
export const usage = `Usage: portable-doc anchors <file | folder>... [--json]
       portable-doc anchors <file | folder>... --since <ref> [--json] [--check]

Lists each doc's heading anchors (as render --heading-ids writes them) and block ids, in document
order: the names a #link to the doc can reach. A folder stands for every .json doc under it.
  --since <ref>  name each anchor or id the doc held at git commit <ref> (HEAD, main, a tag, a hash)
                 and holds no more, with the heading's text then and the closest anchor now (likely
                 its new name). A doc deleted since, under a folder given, is named with all it
                 held; one git sees as renamed is compared under its new name
  --json         print [{ file, anchors }], with --since [{ file, removed: [{ anchor, was, closest }] }]
  --check        with --since: exit 1 when any anchor or id was removed, for a docs site's CI
At most 10,000 docs, each at most 32 MiB.
Exit: 0 listed (with --check: none removed), 1 with --check: some anchor or id was removed,
2 usage error, unreadable file, bad JSON, not a doc, over 32 MiB, or --since outside git or with an unknown ref.`;

export const flags = { '--since': 'since=', '--json': 'json', '--check': 'check' };

const MAX_DOCS = 10_000;
const MAX_DOC_BYTES = 32 * 1024 * 1024;

/** Each name a #link can reach in `doc`, in document order: { anchor, heading } (the heading's text, else null). */
export function anchorList(doc) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const heads = outline(blocks);
  const named = new Map(anchors(heads).map((a, i) => [heads[i].path, { anchor: a, heading: heads[i].text }]));
  const out = new Map();
  eachBlock(blocks, (b, at) => {
    const head = named.get(at);
    if (head && !out.has(head.anchor)) out.set(head.anchor, head);
    if (typeof b.id === 'string' && b.id.trim() !== '' && !out.has(b.id)) out.set(b.id, { anchor: b.id, heading: null });
  });
  return [...out.values()];
}

/** The anchor in `now` most like `gone`, preferring ones new since: contains it, is contained, or within half its length in edits; else null. */
function closestNow(gone, now, fresh) {
  let best = null;
  let bestScore = Infinity;
  for (const name of [...fresh, ...now]) {
    const d = distance(gone, name);
    const near = name.includes(gone) || gone.includes(name) || d <= Math.max(gone.length, name.length) / 2;
    const score = d + (fresh.includes(name) ? 0 : 1000);
    if (near && score < bestScore) [best, bestScore] = [name, score];
  }
  return best;
}

/** What `then` held that `now` does not: [{ anchor, was, closest }]. */
function removedSince(then, now) {
  const names = new Set(now.map((a) => a.anchor));
  const old = new Set(then.map((a) => a.anchor));
  const fresh = [...names].filter((n) => !old.has(n));
  return then.filter((a) => !names.has(a.anchor)).map((a) => ({ anchor: a.anchor, was: a.heading, closest: closestNow(a.anchor, [...names], fresh) }));
}

// git's stdout as bytes, or null when git fails or is not there; no shell.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The repository's top, the commit `ref` names and its renames and deletions to the working tree, or { error }. */
function since(ref, from) {
  const top = git(['rev-parse', '--show-toplevel'], from)?.toString('utf8').replace(/\n$/, '');
  if (!top) return { error: 'not in a git repository, so --since has no commit to read' };
  const commit = ref.startsWith('-') ? null : git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], from)?.toString().trim();
  if (!commit) return { error: `--since ${shown(ref)}: no such commit in this repository` };
  const listed = git(['diff', '-M', '--name-status', '-z', commit, '--'], top);
  if (!listed) return { error: `--since ${shown(ref)}: git diff failed` };
  const renamed = new Map();
  const deleted = [];
  const parts = listed.toString('utf8').split('\0');
  for (let i = 0; i + 1 < parts.length; ) {
    const status = parts[i];
    if (/^[RC]/.test(status)) {
      if (status[0] === 'R') renamed.set(parts[i + 2], parts[i + 1]);
      i += 3;
    } else {
      if (status === 'D') deleted.push(parts[i + 1]);
      i += 2;
    }
  }
  return { top: fs.realpathSync(top), commit, renamed, deleted };
}

/** A doc's anchors at the commit, from its path under the top; null when the commit holds no doc there. */
function anchorsAt(at, p) {
  const bytes = git(['cat-file', 'blob', `${at.commit}:${p}`], at.top);
  if (!bytes || bytes.length > MAX_DOC_BYTES) return null;
  let parsed;
  try {
    parsed = parseDoc(p, utf8Text(bytes).replace(/^﻿/, ''));
  } catch {
    return null;
  }
  return parsed.doc !== undefined && isRenderable(parsed.doc) ? anchorList(parsed.doc) : null;
}

const listLine = (file, a) => `${file}: #${shown(a.anchor)}${a.heading === null ? '' : ` (${shown(a.heading)})`}\n`;
const removedLine = (file, r) => `${file}: #${shown(r.anchor)} removed${r.was === null ? '' : ` (was ${shown(r.was)})`}${r.closest === null ? '' : `, closest now #${shown(r.closest)}`}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder');
  if (files.includes('-')) throw new UsageError('anchors reads files and folders, not stdin');
  if (opts.check && opts.since === undefined) throw new UsageError('--check goes with --since');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  let at;
  if (opts.since !== undefined) {
    // git runs where the docs are, which need not be the current folder's repository.
    const first = files.find((f) => fs.existsSync(f));
    at = since(opts.since, first === undefined ? '.' : isFolder(first) ? first : path.dirname(path.resolve(first)));
    if (at.error) {
      io.stderr(`portable-doc anchors: ${at.error}\n`);
      return 2;
    }
  }
  const under = (file) => path.relative(at.top, fs.realpathSync(file)).split(path.sep).join('/');
  let failed = false;
  const results = [];
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) {
      io.stderr(`${shown(file)}: over 32 MiB, not read\n`);
      failed = true;
      continue;
    }
    const input = await loadDoc(file, io);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      failed = true;
      continue;
    }
    const now = anchorList(input.doc);
    if (!at) {
      results.push({ file: input.name, anchors: now });
      continue;
    }
    const p = under(file);
    const from = at.renamed.get(p);
    const removed = removedSince(anchorsAt(at, from ?? p) ?? [], now);
    if (removed.length) results.push({ file: input.name, ...(from ? { from } : {}), removed });
  }
  if (at) {
    // A doc deleted since the commit, under a folder given, took all it held.
    const given = files.filter((f) => isFolder(f)).map((f) => ({ f, p: under(f) }));
    for (const p of at.deleted.filter((d) => d.endsWith('.json') && path.posix.basename(d) !== 'portable-doc.json')) {
      const g = given.find(({ p: q }) => q === '' || p.startsWith(`${q}/`));
      const then = g && anchorsAt(at, p);
      if (then?.length) results.push({ file: shown(path.join(g.f, path.posix.relative(g.p, p))), deleted: true, removed: removedSince(then, []) });
    }
  }
  if (opts.json) io.stdout(jsonText(results));
  else if (!at) for (const r of results) io.stdout(r.anchors.length ? r.anchors.map((a) => listLine(r.file, a)).join('') : `${r.file}: no anchors\n`);
  else if (!results.length) io.stdout(`no anchor removed since ${shown(opts.since)}\n`);
  else for (const r of results) io.stdout(r.deleted ? `${r.file}: deleted since ${shown(opts.since)}\n${r.removed.map((x) => removedLine(r.file, x)).join('')}` : r.removed.map((x) => removedLine(r.file, x)).join(''));
  if (failed) return 2;
  return opts.check && results.length ? 1 : 0;
}

export const readme = `## Anchors

\`\`\`console
$ npx portable-doc anchors guide.json
guide.json: #harbour-guide (Harbour guide)
guide.json: #welcome
guide.json: #install (Install)
guide.json: #install-cli
guide.json: #berths (Berths)
guide.json: #piers
guide.json: #north
guide.json: #south
\`\`\`

Lists each doc's heading anchors, as \`render --heading-ids\` writes them, and
its block ids, in document order: the names a \`#link\` to the doc can reach. A
folder stands for every .json doc under it.

Docs are linked from other sites, chat and bookmarks by \`#anchor\`, and
renaming a heading silently breaks those links. \`--since <ref>\` reads each
doc at that git commit and names every anchor or id it held then and holds no
more, with the heading's text then and the closest anchor now, likely its new
name:

\`\`\`console
$ npx portable-doc anchors docs --since origin/main --check
docs/guide.json: #install removed (was Install), closest now #installation
docs/guide.json: #intro removed
\`\`\`

A doc deleted since, under a folder given, is named with every anchor it
held; one git sees as renamed (\`git mv\`) is compared under its new name.
\`--json\` prints
\`[{ file, removed: [{ anchor, was, closest }] }]\` (without \`--since\`,
\`[{ file, anchors }]\`), and \`--check\` exits 1 when any was removed, for a
docs site's CI. At most 10,000 docs, each at most 32 MiB.`;
