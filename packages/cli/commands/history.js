// SPDX-License-Identifier: Apache-2.0
// `portable-doc history <file>`: each git commit that changed a doc, newest first, renames followed,
// with the words added and removed and the top-level blocks added, removed, moved and changed,
// blocks matched as diff matches them (../diff-match.js). With --section, only the commits that changed
// one heading's section, followed back through renames. git runs directly, with no shell.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { isHeading, levelOf } from '../block-walk.js';
import { asDoc, diffDocs, wordDiff } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { canon, isMap } from '../diff-shared.js';
import { parseJson } from '../json.js';
import { UsageError, jsonText, parseArgs, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOC_BYTES } from './rename.js';
import { locate } from './section.js';

export const order = 4.1;
export const synopsis = '<file>';
export const summary = 'list the git commits that changed a doc, with words and blocks added and removed';
export const usage = `Usage: portable-doc history <file.json> [--section <#anchor | id>] [--limit N] [--since <date>] [--json | --markdown]

Each git commit that changed the doc, newest first, following renames (git log --follow): its
short hash, date, subject, words added and removed, and top-level blocks added (+), removed (-),
moved (>) and changed (~) against the commit before, blocks matched as diff matches them (by id,
else by content). A commit where the file is not valid JSON or not a doc gets a note instead.
  --section <key>   list only the commits that changed one top-level heading's section (cut as
                    section cuts it), with its words added and removed and the commit's author;
                    the heading is followed back through renames by its id, else as diff matches
                    blocks, else by the closest heading text, to the commit where it first appears.
                    At most the 500 newest commits are read
  --limit N         list at most the N newest commits
  --since <date>    list only commits since the date (anything git log --since takes)
  --json            print a JSON list of { commit, short, date, subject, path, words, blocks, note };
                    with --section { commit, short, date, author, subject, path, heading, words, note }
  --markdown        print a Markdown table for a pull request
Exit: 0 listed, 2 usage error, not in a git repository, no commit holds the file or the newest
version has no such section.`;

export const flags = { '--section': 'section=', '--limit': 'limit=', '--since': 'since=', '--json': 'json', '--markdown': 'markdown' };
const RS = '\x1e';
const US = '\x1f';
const MAX_COMMITS = 500;

// git's stdout as text, or null when git fails or is not installed.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The commits that changed `file`, newest first: [{ commit, short, date, subject, path }], path from the repository's root. */
function commits(file, dir, since) {
  const out = git(['log', '--follow', '--name-only', `--format=${RS}%H${US}%h${US}%as${US}%an${US}%s`, ...(since ? [`--since=${since}`] : []), '--', `./${path.basename(file)}`], dir);
  if (out === null) return null;
  let newer = null; // a commit that names no path (a merge) holds the file under the newer row's path
  return out.toString().split(RS).filter(Boolean).map((record) => {
    const [head, ...names] = record.split('\n');
    const [commit, short, date, author, ...subject] = head.split(US);
    newer = names.find((n) => n !== '') ?? newer;
    return { commit, short, date, author, subject: subject.join(US), path: newer };
  });
}

/** { blocks } of the file at a commit, an empty doc where that commit does not hold it, or { note } when it is not a doc. */
function docAt(row, dir) {
  if (!row) return { blocks: [], rest: {} };
  const bytes = row.path === null ? null : git(['cat-file', 'blob', `${row.commit}:${row.path}`], dir);
  if (bytes === null) return { blocks: [], rest: {} };
  if (bytes.length > MAX_DOC_BYTES) return { note: 'over 32 MiB' };
  let text;
  try {
    text = utf8Text(bytes);
  } catch {
    return { note: 'not UTF-8' };
  }
  const parsed = parseJson(text.replace(/^﻿/, ''));
  if (!parsed.ok) return { note: 'not valid JSON' };
  if (walkDepth(parsed.value) > MAX_VALUE_DEPTH) return { note: `nested deeper than ${MAX_VALUE_DEPTH} levels` };
  return asDoc(parsed.value) ?? { note: 'not a doc' };
}

const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;
// A block the text writer cannot read (not a block at all) has no words.
function textOf(block) {
  try {
    return toPlainText([block]);
  } catch {
    return '';
  }
}

/** Words added and removed from doc a to doc b: matched blocks by a word diff of their plain text, the rest whole. */
export function wordDelta(a, b) {
  const words = { added: 0, removed: 0 };
  const budget = { cells: 40_000_000 };
  const pairs = matchBlocks(a.blocks, b.blocks);
  for (const [i, j] of pairs) {
    for (const { op, text } of wordDiff(textOf(a.blocks[i]), textOf(b.blocks[j]), budget)) {
      if (op === '+') words.added += wordCount(text);
      if (op === '-') words.removed += wordCount(text);
    }
  }
  const [inA, inB] = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))];
  a.blocks.forEach((blk, i) => inA.has(i) || (words.removed += wordCount(textOf(blk))));
  b.blocks.forEach((blk, j) => inB.has(j) || (words.added += wordCount(textOf(blk))));
  return words;
}

/** One history row: the commit with its words and blocks against the commit before, or a note. */
function measure({ author, ...row }, before, dir) {
  const [a, b] = [docAt(before, dir), docAt(row, dir)];
  const out = { ...row, words: null, blocks: null, note: null };
  if (b.note) return { ...out, note: `${b.note} at this commit` };
  if (a.note) return { ...out, note: `${a.note} at the commit before` };
  const { added, removed, moved, changed } = diffDocs(a, b).summary;
  return { ...out, words: wordDelta(a, b), blocks: { added, removed, moved, changed } };
}

const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const own = (b) => (typeof b.id === 'string' && b.id !== '' ? b.id : null);

/** The blocks of the section whose heading is blocks[at]: up to the next top-level heading as high. */
function cut(blocks, at) {
  const to = blocks.findIndex((b, i) => i > at && isTop(b) && levelOf(b) <= levelOf(blocks[at]));
  return blocks.slice(at, to === -1 ? blocks.length : to);
}

/** Dice score of two texts' letter pairs, case folded: 1 the same, 0 nothing shared. */
function likeness(a, b) {
  const pairs = (s) => {
    const m = new Map();
    for (let i = 0; i + 1 < s.length; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const [x, y] = [pairs(a.toLowerCase()), pairs(b.toLowerCase())];
  let shared = 0;
  for (const [k, n] of x) shared += Math.min(n, y.get(k) ?? 0);
  const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0);
  return total === 0 ? Number(a.toLowerCase() === b.toLowerCase()) : (2 * shared) / total;
}

/**
 * Where the heading at newer[at] was in the older blocks, or -1: the top-level heading with its id, else the one
 * diff pairs it with, else among the older headings diff left unpaired the one with the closest text (at least half alike).
 */
function follow(older, newer, at) {
  const id = own(newer[at]);
  const byId = id === null ? -1 : older.findIndex((b) => isTop(b) && own(b) === id);
  if (byId !== -1) return byId;
  const pairs = matchBlocks(older, newer);
  const paired = pairs.find(([, j]) => j === at);
  if (paired && isTop(older[paired[0]])) return paired[0];
  const taken = new Set(pairs.map(([i]) => i));
  const text = textOf(newer[at]).trim();
  let [best, score] = [-1, 0.5];
  older.forEach((b, i) => {
    if (!isTop(b) || taken.has(i)) return;
    const s = likeness(text, textOf(b).trim());
    if (s >= score) [best, score] = [i, s];
  });
  return best;
}

/**
 * The --section rows, newest first: each commit where the section's blocks changed, with its words added and removed,
 * the heading's text then and the author, followed back to the commit where the heading first appears.
 * { rows, read, now } (now: the heading's text at the newest commit) where read is false when the walk stopped at MAX_COMMITS, or { missing, near } when the newest version has no such section.
 */
function sectionRows(all, key, dir) {
  const list = all.slice(0, MAX_COMMITS);
  let newer = docAt(list[0], dir);
  if (newer.note) return { rows: [{ ...list[0], heading: null, words: null, note: `${newer.note} at this commit` }], read: true };
  const hit = locate(newer.blocks, key);
  if (hit.from === undefined) return { missing: true, near: hit.near };
  let at = hit.from;
  const now = textOf(newer.blocks[at]).trim();
  const rows = [];
  for (let i = 0; i < list.length; i++) {
    if (i + 1 === list.length && all.length > list.length) return { rows, read: false, now };
    const older = docAt(list[i + 1], dir);
    const heading = textOf(newer.blocks[at]).trim();
    if (older.note) {
      rows.push({ ...list[i], heading, words: null, note: `${older.note} at the commit before` });
      break;
    }
    const was = follow(older.blocks, newer.blocks, at);
    const [before, after] = [was === -1 ? [] : cut(older.blocks, was), cut(newer.blocks, at)];
    if (canon(before) !== canon(after)) rows.push({ ...list[i], heading, words: wordDelta({ blocks: before }, { blocks: after }), note: was === -1 ? 'the section first appears' : null });
    if (was === -1) break;
    [newer, at] = [older, was];
  }
  return { rows, read: true, now };
}

const counts = (r) => (r.note ? `(${r.note})` : `words +${r.words.added} -${r.words.removed}  blocks +${r.blocks.added} -${r.blocks.removed} >${r.blocks.moved} ~${r.blocks.changed}`);
const mdCell = (s) => shown(s).replace(/[\\|`*_[\]<>]/g, '\\$&');

function markdown(rows) {
  const lines = ['| Commit | Date | Subject | Words | Blocks |', '|---|---|---|---|---|'];
  for (const r of rows) {
    const [words, blocks] = r.note ? [mdCell(r.note), ''] : [`+${r.words.added} -${r.words.removed}`, `+${r.blocks.added} -${r.blocks.removed} >${r.blocks.moved} ~${r.blocks.changed}`];
    lines.push(`| \`${r.short}\` | ${r.date} | ${mdCell(r.subject)} | ${words} | ${blocks} |`);
  }
  return `${lines.join('\n')}\n`;
}

const sectionCounts = (r, now) => `${r.words ? `words +${r.words.added} -${r.words.removed}` : ''}${r.heading !== null && r.heading !== now ? `  as "${shown(r.heading)}"` : ''}${r.note ? `  (${r.note})` : ''}`.trimStart();

function sectionMarkdown(rows) {
  const lines = ['| Commit | Date | Author | Subject | Heading | Words |', '|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| \`${r.short}\` | ${r.date} | ${mdCell(r.author)} | ${mdCell(r.subject)} | ${mdCell(r.heading ?? '')} | ${r.words ? `+${r.words.added} -${r.words.removed}` : ''}${r.note ? `${r.words ? ' ' : ''}${mdCell(r.note)}` : ''} |`);
  return `${lines.join('\n')}\n`;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.markdown) throw new UsageError('--json cannot go with --markdown');
  if (files.length !== 1) throw new UsageError('give one file');
  if (files[0] === '-') throw new UsageError('history reads a file in a git repository, not stdin');
  if (opts.limit !== undefined && (!/^[0-9]+$/.test(opts.limit) || Number(opts.limit) < 1)) throw new UsageError(`--limit takes a whole number from 1, not "${shown(opts.limit)}"`);
  const file = files[0];
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') {
    io.stderr(`${shown(file)}: not in a git repository, so it has no history\n`);
    return 2;
  }
  const all = commits(file, dir);
  if (!all?.length) {
    io.stderr(`${shown(file)}: no commit in this repository holds it\n`);
    return 2;
  }
  // Each row is measured against the next older one, so --since is asked of git apart and the full list kept.
  const since = opts.since === undefined ? null : new Set((commits(file, dir, opts.since) ?? []).map((r) => r.commit));
  const limit = opts.limit === undefined ? undefined : Number(opts.limit);
  if (opts.section !== undefined) {
    const walk = sectionRows(all, opts.section, dir);
    if (walk.missing) {
      io.stderr(`${shown(file)}: no section ${shown(opts.section)} at the newest commit${walk.near === undefined ? '' : `\nDid you mean ${shown(walk.near)}?`}\n`);
      return 2;
    }
    if (!walk.read) io.stderr(`${shown(file)}: read the ${MAX_COMMITS} newest commits only; older changes to the section are not listed\n`);
    const rows = walk.rows.filter((r) => since === null || since.has(r.commit)).slice(0, limit).map(({ commit, short, date, author, subject, path: p, heading, words, note }) => ({ commit, short, date, author, subject, path: p, heading, words, note }));
    if (opts.json) io.stdout(jsonText(rows));
    else if (opts.markdown) io.stdout(sectionMarkdown(rows));
    else io.stdout(rows.map((r) => `${r.short}  ${r.date}  ${shown(r.author)}  ${shown(r.subject)}  ${sectionCounts(r, walk.now)}\n`).join(''));
    return 0;
  }
  const picked = all.map((_, i) => i).filter((i) => since === null || since.has(all[i].commit));
  const rows = picked.slice(0, limit).map((i) => measure(all[i], all[i + 1], dir));
  if (opts.json) io.stdout(jsonText(rows));
  else if (opts.markdown) io.stdout(markdown(rows));
  else io.stdout(rows.map((r) => `${r.short}  ${r.date}  ${shown(r.subject)}  ${counts(r)}\n`).join(''));
  return 0;
}

export const readme = `## History

\`\`\`console
$ npx portable-doc history guide.json --limit 3
4f2a9c1  2026-11-30  Cut the old install notes  words +12 -140  blocks +1 -4 >0 ~2
b81e077  2026-11-21  Rename to guide.json  words +0 -0  blocks +0 -0 >0 ~0
09d3e5a  2026-11-20  First draft  words +310 -0  blocks +9 -0 >0 ~0
\`\`\`

\`history\` tells a doc's story from git: each commit that changed the file,
newest first, following renames (\`git log --follow\`), with its short hash,
date, subject, the words added and removed, and the top-level blocks added
(\`+\`), removed (\`-\`), moved (\`>\`) and changed (\`~\`) against the commit
before. Blocks are matched as \`diff\` matches them, by id, else by content,
and words are counted on the plain text, a matched block by a word diff. A
commit where the file is not valid JSON or not a doc is listed with a note
instead of counts. \`--limit 10\` keeps the ten newest, \`--since 2026-11-01\`
takes any date \`git log --since\` takes, \`--json\` prints the rows and
\`--markdown\` a table for a pull request. git runs without a shell. Exit 2
outside a git repository or when no commit holds the file.

\`--section '#install'\` tells one section's story instead: the top-level
heading and the blocks under it, cut as \`section\` cuts them, in each
version, listing only the commits where that section changed, with the words
added and removed in it and the commit's author. The heading is followed back
through renames, by its id, else as \`diff\` matches blocks, else by the
closest heading text in the version before, down to the commit where it first
appears; a row where it had another name says so. At most the 500 newest
commits are read.`;
