// SPDX-License-Identifier: Apache-2.0
// `portable-doc history <file>`: each git commit that changed a doc, newest first, renames followed,
// with the words added and removed and the top-level blocks added, removed, moved and changed,
// blocks matched as diff matches them (../diff-match.js). git runs directly, with no shell.
// --section follows one heading's section back through the commits instead of the whole doc.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { slug } from '../anchors.js';
import { isHeading, levelOf } from '../block-walk.js';
import { asDoc, diffDocs, wordDiff } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { parseJson } from '../json.js';
import { UsageError, jsonText, parseArgs, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { locate } from './section.js';

export const order = 4.1;
export const synopsis = '<file>';
export const summary = 'list the git commits that changed a doc, with words and blocks added and removed';
export const usage = `Usage: portable-doc history <file.json> [--limit N] [--since <date>] [--section <#anchor | id>] [--json | --markdown]

Each git commit that changed the doc, newest first, following renames (git log --follow): its
short hash, date, subject, words added and removed, and top-level blocks added (+), removed (-),
moved (>) and changed (~) against the commit before, blocks matched as diff matches them (by id,
else by content). A commit where the file is not valid JSON or not a doc gets a note instead.
  --limit N         list at most the N newest commits
  --since <date>    list only commits since the date (anything git log --since takes)
  --section <name>  only the commits that changed the section of the top-level heading with
                    that id or #anchor (cut as section cuts it), with the words added and
                    removed in it and the author; the heading is followed back by its id, else
                    by the closest heading text, to the commit where it first appears (at most
                    500 commits read)
  --json            print a JSON list of { commit, short, date, author, subject, path, words,
                    blocks, note }; with --section, heading (its text then) in place of blocks
  --markdown        print a Markdown table for a pull request
Exit: 0 listed, 2 usage error, not in a git repository, no commit holds the file or a --section the
newest version has not.`;

export const flags = { '--limit': 'limit=', '--since': 'since=', '--section': 'section=', '--json': 'json', '--markdown': 'markdown' };
const RS = '\x1e';
const US = '\x1f';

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
    const [commit, short, date, author, subject] = head.split(US);
    newer = names.find((n) => n !== '') ?? newer;
    return { commit, short, date, author, subject, path: newer };
  });
}

/** { blocks } of the file at a commit, an empty doc where that commit does not hold it, or { note } when it is not a doc. */
function docAt(row, dir) {
  if (!row) return { blocks: [], rest: {} };
  const bytes = row.path === null ? null : git(['cat-file', 'blob', `${row.commit}:${row.path}`], dir);
  if (bytes === null) return { blocks: [], rest: {} };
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
function measure(row, before, dir) {
  const [a, b] = [docAt(before, dir), docAt(row, dir)];
  const out = { ...row, words: null, blocks: null, note: null };
  if (b.note) return { ...out, note: `${b.note} at this commit` };
  if (a.note) return { ...out, note: `${a.note} at the commit before` };
  const { added, removed, moved, changed } = diffDocs(a, b).summary;
  return { ...out, words: wordDelta(a, b), blocks: { added, removed, moved, changed } };
}

export const MAX_SECTION_COMMITS = 500;
const isTop = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);
const headText = (b) => textOf(b).trim();

/** A Dice score of the letter pairs of two headings' slugs: 1 for the same text, 0 for nothing shared. */
function likeness(x, y) {
  if (x === y) return 1;
  const pairs = (t) => Array.from({ length: Math.max(t.length - 1, 0) }, (_, i) => t.slice(i, i + 2));
  const [a, b] = [pairs(slug(x)), pairs(slug(y))];
  const left = new Map();
  for (const p of a) left.set(p, (left.get(p) ?? 0) + 1);
  let shared = 0;
  for (const p of b) if (left.get(p) > 0) left.set(p, left.get(p) - 1), shared++;
  return a.length + b.length === 0 ? 0 : (2 * shared) / (a.length + b.length);
}

/** The index of the top-level heading in `blocks` that is `head`: by its non-empty id, else the closest text (0.5 or more), else -1. */
function findHead(blocks, head) {
  const id = typeof head.id === 'string' && head.id !== '' ? head.id : null;
  const byId = id === null ? -1 : blocks.findIndex((b) => isTop(b) && b.id === id);
  if (byId !== -1) return byId;
  const text = headText(head);
  let [best, score] = [-1, 0];
  blocks.forEach((b, i) => {
    const s = isTop(b) ? likeness(text, headText(b)) : 0;
    if (s >= 0.5 && s > score) [best, score] = [i, s];
  });
  return best;
}

/** The heading at `at` and each block after it up to the next top-level heading as high. */
function cut(blocks, at) {
  const level = levelOf(blocks[at]);
  const to = blocks.findIndex((b, i) => i > at && isTop(b) && levelOf(b) <= level);
  return blocks.slice(at, to === -1 ? blocks.length : to);
}

/**
 * The rows of the commits that changed the section `key` names in the newest version, newest first, each measured
 * against the commit before, the heading followed back until the commit where it first appears: { rows, capped },
 * or { error }.
 */
function sectionRows(all, key, dir) {
  let b = docAt(all[0], dir);
  if (b.note) return { error: `${b.note} at the newest commit` };
  const hit = locate(b.blocks, key);
  if (!('from' in hit)) return { error: `no section "${shown(key)}"${hit.near === undefined ? '' : `, did you mean "${shown(hit.near)}"?`}` };
  let [at, head] = [hit.from, b.blocks[hit.from]];
  const rows = [];
  const upTo = Math.min(all.length, MAX_SECTION_COMMITS);
  for (let i = 0; i < upTo; i++) {
    const a = docAt(all[i + 1], dir);
    const row = { ...all[i], heading: null, words: null, note: null };
    if (b.note || a.note) {
      rows.push({ ...row, note: b.note ? `${b.note} at this commit` : `${a.note} at the commit before` });
      [b, at] = [a, null];
      continue;
    }
    if (at === null) at = findHead(b.blocks, head);
    if (at === -1) return { rows, capped: false };
    head = b.blocks[at];
    const was = findHead(a.blocks, head);
    const [before, after] = [was === -1 ? [] : cut(a.blocks, was), cut(b.blocks, at)];
    if (JSON.stringify(before) !== JSON.stringify(after)) rows.push({ ...row, heading: headText(head), words: wordDelta({ blocks: before }, { blocks: after }) });
    if (was === -1) return { rows, capped: false };
    [b, at] = [a, was];
  }
  return { rows, capped: upTo < all.length };
}

const sectionLine = (r) => `${r.short}  ${r.date}  ${shown(r.author)}  ${shown(r.subject)}  ${r.note ? `(${r.note})` : `words +${r.words.added} -${r.words.removed}  in "${shown(r.heading)}"`}\n`;

function sectionMarkdown(rows) {
  const lines = ['| Commit | Date | Author | Subject | Heading | Words |', '|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| \`${r.short}\` | ${r.date} | ${mdCell(r.author)} | ${mdCell(r.subject)} | ${r.note ? '' : mdCell(r.heading)} | ${r.note ? mdCell(r.note) : `+${r.words.added} -${r.words.removed}`} |`);
  return `${lines.join('\n')}\n`;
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

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.markdown) throw new UsageError('--json cannot go with --markdown');
  if (files.length !== 1) throw new UsageError('give one file');
  if (files[0] === '-') throw new UsageError('history reads a file in a git repository, not stdin');
  if (opts.section === '') throw new UsageError('--section takes a heading id or #anchor');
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
  const cap = opts.limit === undefined ? undefined : Number(opts.limit);
  if (opts.section !== undefined) {
    const found = sectionRows(all, opts.section, dir);
    if (found.error) {
      io.stderr(`${shown(file)}: ${found.error}\n`);
      return 2;
    }
    const rows = found.rows.filter((r) => since === null || since.has(r.commit)).slice(0, cap);
    if (found.capped) io.stderr(`${shown(file)}: stopped after ${MAX_SECTION_COMMITS} commits; older ones were not read\n`);
    io.stdout(opts.json ? jsonText(rows) : opts.markdown ? sectionMarkdown(rows) : rows.map(sectionLine).join(''));
    return 0;
  }
  const picked = all.map((_, i) => i).filter((i) => since === null || since.has(all[i].commit));
  const rows = picked.slice(0, cap).map((i) => measure(all[i], all[i + 1], dir));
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
\`--markdown\` a table for a pull request. \`--section '#install'\` (or a
heading id) tells one section's story instead: only the commits that changed
that heading's section, cut as \`section\` cuts it, with the words added and
removed in it and the commit's author. The heading is followed back through a
rename by its id, else by the closest heading text in the version before, and
the list stops at the commit where the section first appears; at most 500
commits are read. git runs without a shell. Exit 2 outside a git repository,
when no commit holds the file or for a \`--section\` the newest version has not.`;
