// SPDX-License-Identifier: Apache-2.0
// `portable-doc anchors`: the #anchors a doc answers to (heading anchors and block ids), and with
// --since <ref> the ones a git commit's version had that the working tree has lost, and with --unused the ones no doc links to.
// --rename rewords one heading and moves every link to its anchor across the folder, with the lsp's edits (heading-relink.js).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mergeRedirects, readRedirects, redirectsText } from '../anchor-redirects.js';
import { anchors as headingAnchors } from '../anchors.js';
import { unusedAnchors } from '../anchors-unused.js';
import { eachBlock } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { indentUnit, laidWith } from '../format-indent.js';
import { headingLinkEdits, pageKeys, relinkHeading } from '../heading-relink.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, distance, isNote, isRenderable, jsonText, number, parseArgs, parseDoc, readUtf8, readWords, utf8Text, writeWords } from '../shared.js';
import { lineStarts, offsetAt, parseText } from '../lsp-text.js';
import { shown } from '../words.js';
import { outline } from './outline.js';
import { MAX_DOC_BYTES } from './rename.js';

export const order = 7.05;
export const synopsis = '<file-or-folder>...';
export const summary = 'list the #anchors a doc answers to, name the ones lost since a git commit, or the ones nothing links to';
export const usage = `Usage: portable-doc anchors <file-or-folder>... [--since <ref>] [--json] [--check]
       portable-doc anchors <file-or-folder>... --since <ref> --redirects <file> [--redirects-format json|js] [--merge]
       portable-doc anchors <file-or-folder>... --unused [--ignore-toc] [--min-level N] [--json]

Each doc's heading anchors (as render --heading-ids writes them) and block ids, the names a
#link can reach. A folder stands for every .json doc and .md or .markdown note under it.
  --since <ref>  read each doc at that git commit and name every anchor or id it had that is gone
             now, with its heading text then and the likely new anchor; a doc deleted since then
             loses all of its anchors. A doc renamed since then (git's rename detection, as
             git mv gives) is compared under its new name. At most 10,000 docs.
  --json     print a list of { file, anchors: [{ anchor, heading }] }; with --since
             { file, removed: [{ anchor, was, closest }] } per doc that lost any, deleted: true for a deleted doc
  --check    with --since, exit 1 when any anchor was removed
  --redirects <file>  with --since, also write a map of { doc, from, to }: each removed anchor with one
             clear new anchor (none tied, as links --check --fix picks), doc its path from the top of
             the repository. A tied one is named on stderr and left out, as is one with no new anchor
  --redirects-format json|js  json (the default), or js: a small script for each page of a docs site
             that, on load, swaps an old #anchor in the address for its new one (history.replaceState)
  --merge    with --redirects, add to the map already in that file (json or js) instead of
             replacing it: an older entry that led to a now-removed anchor leads on to its new one
  --unused   name each heading anchor and block id that no doc given links to, top-level headings
             first: a #name within its doc, a relative address's #name (guide.json#install) and a
             [[Doc#Heading]] across docs, resolved as links --check resolves them, and the items
             a toc block shows; --json prints { file, unused: [{ anchor, text, level }] } per doc with any.
             Each doc at most 32 MiB
  --ignore-toc   with --unused, a toc block's items are not counted as links
  --min-level N  with --unused, leave out headings above level N (1 to 6; 2 skips h1s)
  --rename <file>#<anchor>  give that heading the words --to names (its first run's marks kept) and
             move every link to its old anchor in the docs given (else the file's folder) to its
             new one: #anchor in the doc, ./doc.json#anchor in others, [[Doc#Heading]] and toc
             items, with the edits the lsp's Update links makes; each doc changed is written in place
  --to <text>  with --rename, the heading's new words
  --keep-id  with --rename, give the heading its old anchor as its id, so no link changes
  --dry-run  with --rename, name each doc and link it would change and write nothing
Exit: 0 listed or nothing removed, 1 an anchor was removed under --check, 2 usage error, unreadable file, bad JSON, not a doc, not in a git repository or no such commit.`;

export const flags = { '--since': 'since=', '--json': 'json', '--check': 'check', '--redirects': 'redirects=', '--redirects-format': 'redirectsFormat=', '--merge': 'merge', '--unused': 'unused', '--ignore-toc': 'ignoreToc', '--min-level': 'minLevel=', '--rename': 'rename=', '--to': 'to=', '--keep-id': 'keepId', '--dry-run': 'dryRun' };

export const MAX_DOCS = 10000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Every name a #link can reach in `doc`, in order: Map name → { heading (its text, or null for a block id), level (null for a block id), path, type }. */
export function namesOf(doc) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const out = new Map(headingAnchors(heads).map((a, i) => [a, { heading: heads[i].text, level: heads[i].level, path: heads[i].path, type: 'heading' }]));
  eachBlock(blocks, (b, at) => {
    if (typeof b.id === 'string' && b.id.trim() !== '' && !out.has(b.id)) out.set(b.id, { heading: null, level: null, path: at, type: String(b.type) });
  });
  return out;
}

// Edit-distance cells one doc's likely-new-anchor guesses may cost: past it a removed anchor is still
// named, with closest null unless a new heading took its place. A doc of thousands of renamed long
// headings would otherwise cost hours (each guess is length x length per name compared).
export const MAX_GUESS_WORK = 10_000_000;

/**
 * The anchor `name` (gone from `now`) most likely became: a new heading at its place, else a close new name, else a near
 * one. When two names tie for it, ctx.ties gets name → both (the first is still the guess).
 */
function likely(name, then, now, ctx) {
  const was = then.get(name);
  const same = was.heading !== null && ctx.atPath.get(was.path);
  if (same) return same;
  const near = (n) => {
    ctx.work -= name.length * n.length;
    return ctx.work >= 0;
  };
  let best;
  let tied = [];
  let score = 0.5;
  for (const n of ctx.added) {
    if (!near(n)) return null;
    const s = distance(name, n) / Math.max(name.length, n.length);
    if (s < score) [best, score, tied] = [n, s, [n]];
    else if (s === score && best !== undefined) tied.push(n);
  }
  if (best !== undefined) return tie(ctx, name, tied), best;
  const names = [...now.keys()];
  for (const n of names) if (!near(n)) return null;
  const guess = closest(name, names);
  const off = (n) => distance(name.toLowerCase(), n.toLowerCase());
  if (guess !== undefined && ctx.ties) tie(ctx, name, names.filter((n) => off(n) === off(guess)));
  return guess ?? null;
}

const tie = (ctx, name, names) => names.length > 1 && ctx.ties?.set(name, names);

/** What `then` had that `now` has not: [{ anchor, was, closest }]; `ties` (a Map) gets each anchor whose closest is not one clear match. */
export function removedSince(then, now, ties = undefined) {
  const added = [...now.keys()].filter((n) => !then.has(n));
  const atPath = new Map();
  for (const n of added) if (now.get(n).heading !== null && !atPath.has(now.get(n).path)) atPath.set(now.get(n).path, n);
  const ctx = { added, atPath, ties, work: MAX_GUESS_WORK };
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
export function since(ref, first) {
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
export const fromTop = (top, file) => path.relative(top, real(file)).split(path.sep).join('/');

/** The doc at `commit` under `rel`: { doc }, {} when the commit holds no file there, or { failure }. */
export async function docAt(top, commit, rel) {
  const bytes = git(['cat-file', 'blob', `${commit}:${rel}`], top);
  if (!bytes) return {};
  if (bytes.length > MAX_DOC_BYTES) return { failure: 'over 32 MiB, not read' };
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

const tooBig = (file) => {
  try {
    return fs.statSync(file).size > MAX_DOC_BYTES;
  } catch {
    return false;
  }
};

export const isDocPath = (p) => /\.(?:json|md|markdown)$/i.test(p) && path.posix.basename(p) !== 'portable-doc.json';

export async function run(args, io) {
  const { files: inputs, opts } = parseArgs(flags, args);
  if (opts.rename !== undefined) return renameHeading(inputs, opts, io);
  if (opts.to !== undefined || opts.keepId || opts.dryRun) throw new UsageError(`${opts.to !== undefined ? '--to' : opts.keepId ? '--keep-id' : '--dry-run'} goes with --rename <file>#<anchor>`);
  if (!inputs.length) throw new UsageError('give a file or folder');
  if (inputs.includes('-')) throw new UsageError('anchors reads files, not stdin');
  if (opts.check && opts.since === undefined) throw new UsageError('--check goes with --since <ref>');
  if (opts.redirects !== undefined && opts.since === undefined) throw new UsageError('--redirects goes with --since <ref>');
  if (opts.redirects === undefined && (opts.merge || opts.redirectsFormat !== undefined)) throw new UsageError(`${opts.merge ? '--merge' : '--redirects-format'} goes with --redirects <file>`);
  if (opts.redirectsFormat !== undefined && !['json', 'js'].includes(opts.redirectsFormat)) throw new UsageError(`--redirects-format takes json or js, not ${shown(opts.redirectsFormat)}`);
  if (opts.unused && opts.since !== undefined) throw new UsageError('--unused lists what is there now: leave out --since');
  if (!opts.unused && (opts.ignoreToc || opts.minLevel !== undefined)) throw new UsageError(`${opts.ignoreToc ? '--ignore-toc' : '--min-level'} goes with --unused`);
  const minLevel = number('--min-level', opts.minLevel, { max: 6, fallback: 1 });
  const files = inputs.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
  const repo = opts.since === undefined ? null : since(opts.since, inputs[0]);
  if (repo?.error) {
    io.stderr(`${repo.error}\n`);
    return 2;
  }
  let failed = false;
  const listed = [];
  const read = [];
  const redirects = [];
  for (const file of files) {
    if (opts.unused && tooBig(file)) {
      failed = true;
      io.stderr(`${shown(file)}: over 32 MiB, not read\n`);
      continue;
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const now = namesOf(input.doc);
    if (opts.unused) {
      read.push({ file, name: input.name, doc: input.doc, names: now });
      continue;
    }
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
      const ties = new Map();
      const removed = removedSince(namesOf(old.doc), now, ties);
      if (removed.length) listed.push({ file: input.name, removed });
      for (const { anchor, closest: to } of opts.redirects === undefined ? [] : removed) {
        if (ties.has(anchor)) io.stderr(`${input.name}: #${shown(anchor)} has no one clear new anchor (${ties.get(anchor).map((n) => `#${shown(n)}`).join(' or ')}), left out of the redirects\n`);
        else if (to) redirects.push({ doc: rel, from: anchor, to });
      }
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
  if (opts.unused) {
    const unused = unusedAnchors(read, { ignoreToc: opts.ignoreToc, minLevel });
    if (opts.json) io.stdout(jsonText(unused.map((d) => ({ file: d.file, unused: d.unused.map(({ anchor, text, level }) => ({ anchor, text, level })) }))));
    else if (!unused.length) io.stdout(`no unused anchors in ${read.length} ${read.length === 1 ? 'doc' : 'docs'}\n`);
    else io.stdout(unused.map((d) => `${d.file}:\n${d.unused.map((a) => `  #${shown(a.anchor)}  ${a.level === null ? `(${shown(a.type)})` : `h${a.level} ${shown(a.text)}`}\n`).join('')}`).join(''));
    return failed ? 2 : 0;
  }
  if (opts.json) io.stdout(jsonText(listed.map((d) => (d.anchors ? { file: d.file, anchors: d.anchors.map(({ anchor, heading }) => ({ anchor, heading })) } : d))));
  else if (!repo) io.stdout(listed.map((d) => `${d.file}:${d.anchors.length ? '' : ' no anchors'}\n${d.anchors.map((a) => `  #${shown(a.anchor)}  ${a.heading === null ? `(${shown(a.type)})` : shown(a.heading)}\n`).join('')}`).join(''));
  else if (!listed.length) io.stdout(`no anchor removed since ${shown(opts.since)} in ${files.length} ${files.length === 1 ? 'doc' : 'docs'}\n`);
  else {
    const line = (d, r) => `${d.file}: #${shown(r.anchor)} removed${r.was === null ? '' : ` (was "${shown(r.was)}")`}${r.closest ? `, likely now #${shown(r.closest)}` : ''}\n`;
    io.stdout(listed.map((d) => (d.deleted ? `${d.file}: deleted since ${shown(opts.since)}\n` : '') + d.removed.map((r) => line(d, r)).join('')).join(''));
  }
  if (opts.redirects !== undefined && !failed && !writeRedirects(opts, redirects, io)) return 2;
  if (failed) return 2;
  return opts.check && listed.length ? 1 : 0;
}

/** `text` with LSP text edits applied, the last first. */
function applyEdits(text, edits) {
  const starts = lineStarts(text);
  const spans = edits.map((e) => [offsetAt(text, starts, e.range.start), offsetAt(text, starts, e.range.end), e.newText]).sort((a, b) => b[0] - a[0]);
  return spans.reduce((out, [from, to, value]) => out.slice(0, from) + value + out.slice(to), text);
}

/** Each link an edit moves, as `  old -> new` lines. */
const editLines = (text, edits) => {
  const starts = lineStarts(text);
  return edits.map((e) => `  ${shown(JSON.parse(text.slice(offsetAt(text, starts, e.range.start), offsetAt(text, starts, e.range.end))))} -> ${shown(JSON.parse(e.newText))}\n`).join('');
};

/** A heading block given `words`: its first inline run keeps its marks and takes the words, the rest go. */
function reword(block, words) {
  if (Array.isArray(block.content) && block.content.length) {
    const first = isMap(block.content[0]) && block.content[0].type === 'text' ? block.content[0] : { type: 'text' };
    block.content = [{ ...first, value: words }];
  } else if (Array.isArray(block.content)) block.content = [{ type: 'text', value: words }];
  if (typeof block.text === 'string' || !Array.isArray(block.content)) block.text = words;
}

/** anchors --rename: reword one heading and move each link to its old anchor in the docs given to its new one. */
async function renameHeading(inputs, opts, io) {
  const other = ['since', 'unused', 'json', 'check', 'redirects'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--rename rewords a heading: leave out --${other.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  const cut = opts.rename.lastIndexOf('#');
  if (cut <= 0 || cut === opts.rename.length - 1) throw new UsageError(`--rename takes <file>#<anchor>, not ${shown(opts.rename)}`);
  if (opts.to === undefined || opts.to.trim() === '') throw new UsageError('--rename needs --to "<new heading text>"');
  if (inputs.includes('-')) throw new UsageError('anchors reads files, not stdin');
  const target = path.resolve(opts.rename.slice(0, cut));
  const old = opts.rename.slice(cut + 1);
  const name = shown(opts.rename.slice(0, cut));
  if (tooBig(target)) return io.stderr(`${name}: over 32 MiB, not read\n`), 2;
  let text;
  try {
    text = readUtf8(target);
  } catch (error) {
    return io.stderr(`${name}: ${readWords(error)}\n`), 2;
  }
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return io.stderr(`${name}: not a doc\n`), 2;
  if (lossyAt(parsed.body)) return io.stderr(`${name}: left as it is, as a rewrite would change a value in it\n`), 2;
  const heads = outline(blocksOf(parsed.doc));
  const names = headingAnchors(heads);
  const at = names.indexOf(old);
  if (at < 0) {
    const near = closest(old, names) ?? names.reduce((best, n) => (best === undefined || distance(old, n) < distance(old, best) ? n : best), undefined);
    throw new UsageError(`${name} has no heading #${shown(old)}${near === undefined ? '' : `; the closest is #${shown(near)}`}`);
  }
  const after = structuredClone(parsed.doc);
  let block;
  eachBlock(blocksOf(after), (b, p) => {
    if (!block && p === heads[at].path) block = b;
  });
  if (opts.keepId && heads[at].id === null) block.id = old;
  reword(block, opts.to);
  const to = headingAnchors(outline(blocksOf(after)))[at];
  const keys = pageKeys(target, parsed.doc.title);
  const moving = (n) => `${opts.dryRun ? 'would move' : 'moved'} ${n} link${n === 1 ? '' : 's'}`;
  io.stdout(`${name}: #${shown(old)} "${shown(heads[at].text)}" ${opts.dryRun ? 'would be' : 'is now'} "${shown(opts.to)}"${to === old ? '' : `, anchor #${shown(to)}`}\n`);
  const writes = [];
  if (to !== old) {
    const own = headingLinkEdits(text, null, target, old, to, keys);
    if (own.count) io.stdout(`${name}: ${moving(own.count)}\n${editLines(text, own.edits)}`);
    relinkHeading(after, null, target, old, to, keys);
    const given = (inputs.length ? inputs : [path.dirname(target)]).flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
    const files = [...new Set(given.filter((f) => /\.json$/i.test(f) && isDocPath(f.split(path.sep).join('/')) && path.resolve(f) !== target))];
    if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs, more than ${MAX_DOCS} at once: give fewer files or folders`);
    for (const file of files) {
      let body;
      try {
        body = tooBig(file) ? null : readUtf8(file);
      } catch (error) {
        io.stderr(`${shown(file)}: ${readWords(error)}\n`);
        continue;
      }
      const found = body === null ? null : headingLinkEdits(body, path.dirname(path.resolve(file)), target, old, to, keys);
      if (!found?.count) continue;
      io.stdout(`${shown(file)}: ${moving(found.count)}\n${editLines(body, found.edits)}`);
      writes.push([file, applyEdits(body, found.edits)]);
    }
  }
  const laid = laidWith(after, indentUnit(undefined));
  writes.unshift([target, (text === parsed.body ? '' : '\uFEFF') + (/^[^\n]*\r\n/.test(parsed.body) ? laid.replace(/\n/g, '\r\n') : laid)]);
  if (opts.dryRun) return 0;
  let code = 0;
  for (const [file, out] of writes) {
    try {
      fs.writeFileSync(file, out);
    } catch (error) {
      io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  return code;
}

/** Write the --redirects file, merged with the one there under --merge; false (named on stderr) when it cannot be. */
function writeRedirects(opts, added, io) {
  let earlier = [];
  if (opts.merge && fs.existsSync(opts.redirects)) {
    let text;
    try {
      text = readUtf8(opts.redirects);
    } catch (error) {
      return io.stderr(`${shown(opts.redirects)}: cannot read: ${readWords(error)}\n`), false;
    }
    const map = readRedirects(text);
    if (map.error) return io.stderr(`${shown(opts.redirects)}: ${map.error}, so --merge cannot add to it\n`), false;
    earlier = map.entries;
  }
  try {
    fs.writeFileSync(opts.redirects, redirectsText(mergeRedirects(earlier, added), opts.redirectsFormat));
  } catch (error) {
    return io.stderr(`${shown(opts.redirects)}: cannot write: ${writeWords(error)}\n`), false;
  }
  return true;
}

export const readme = `## Anchors

\`\`\`console
$ npx portable-doc anchors guide.json
guide.json:
  #guide  Guide
  #setup  Setup
  #install  Install
  #p1  (paragraph)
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

\`--redirects <file>\` keeps those outside links working: it also writes a map of
\`{ doc, from, to }\`, one for each removed anchor with one clear new anchor (none
tied, the rule \`links --check --fix\` uses), \`doc\` the doc's path from the top
of the repository. A tied one is named on stderr and left out. With
\`--redirects-format js\` the file is a small script instead, no network and no
eval: loaded on a page whose path ends with the doc's (\`/docs/guide\`,
\`/docs/guide.html\` or \`/guide/\` for \`docs/guide.json\`), it swaps an old
\`#install\` in the address for \`#installation\` with \`history.replaceState\`.
\`--merge\` adds to the map already in the file, so redirects pile up across
releases: an older entry that led to an anchor removed now leads on to its new one.

\`--unused\` names the sections a reader can reach only by scrolling: each
heading anchor and block id that no doc given links to, grouped by doc, top-level
headings first. A \`#name\` link counts within its doc, \`guide.json#install\` and
\`[[Guide#Install]]\` across docs, each resolved as \`links --check\` resolves it,
and a toc block counts for the items it shows (\`--ignore-toc\` leaves those out).
\`--min-level 2\` skips h1s; \`--json\` prints \`{ file, unused: [{ anchor, text,
level }] }\` for each doc with any, \`text\` and \`level\` null for a block id.
A doc over 32 MiB is named on stderr and not read, and the run exits 2.

\`--rename guide.json#setup --to "Getting set up"\` rewords a heading from the
command line, its first run's marks kept, and moves every link to its old anchor
in the docs given (else the doc's folder) to its new one: \`#setup\` in the doc,
\`./guide.json#setup\` in others, \`[[Guide#Setup]]\` and toc items, with the
same edits the editor's Update links makes. Each changed doc is written in
place, and each link moved is named. \`--keep-id\` gives the heading its old
anchor as its id instead, so no link changes; \`--dry-run\` names each doc and
link and writes nothing. An anchor the doc has no heading for is a usage error
naming the closest.`;
