// SPDX-License-Identifier: Apache-2.0
// `portable-doc history <file>`: each git commit that changed a doc, newest first, renames followed,
// with the words added and removed and the top-level blocks added, removed, moved and changed,
// blocks matched as diff matches them (../diff-match.js); with --section, only the commits that changed one
// section (../history-section.js). git runs directly, with no shell.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { asDoc, diffDocs, wordDiff } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { MAX_SECTION_COMMITS, sectionHistory } from '../history-section.js';
import { parseJson } from '../json.js';
import { UsageError, jsonText, parseArgs, utf8Text } from '../shared.js';
import { shown } from '../words.js';

export const order = 4.1;
export const synopsis = '<file>';
export const summary = 'list the git commits that changed a doc, with words and blocks added and removed';
export const usage = `Usage: portable-doc history <file.json> [--section <#anchor | id>] [--limit N] [--since <date>] [--json | --markdown]

Each git commit that changed the doc, newest first, following renames (git log --follow): its
short hash, date, subject, words added and removed, and top-level blocks added (+), removed (-),
moved (>) and changed (~) against the commit before, blocks matched as diff matches them (by id,
else by content). A commit where the file is not valid JSON or not a doc gets a note instead.
  --section <key>   list only the commits that changed that top-level heading's section (cut as
                    section cuts it), with words added and removed in it and the commit's author,
                    following the heading back through renames (by id, else by its closest text)
                    to the commit where it first appears; at most ${MAX_SECTION_COMMITS} commits are read
  --limit N         list at most the N newest commits
  --since <date>    list only commits since the date (anything git log --since takes)
  --json            print a JSON list of { commit, short, date, subject, path, words, blocks, note };
                    with --section, { commit, short, date, author, subject, path, heading, words, note }
  --markdown        print a Markdown table for a pull request
Exit: 0 listed, 2 usage error, not in a git repository, no commit holds the file or, with --section,
the newest commit has no such section.`;

export const flags = { '--section': 'section=', '--limit': 'limit=', '--since': 'since=', '--json': 'json', '--markdown': 'markdown' };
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

/** The commits that changed `file`, newest first: [{ commit, short, date, author, subject, path }], path from the repository's root. */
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
  const { commit, short, date, subject, path: at } = row;
  const out = { commit, short, date, subject, path: at, words: null, blocks: null, note: null };
  if (b.note) return { ...out, note: `${b.note} at this commit` };
  if (a.note) return { ...out, note: `${a.note} at the commit before` };
  const { added, removed, moved, changed } = diffDocs(a, b).summary;
  return { ...out, words: wordDelta(a, b), blocks: { added, removed, moved, changed } };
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

/** The --section rows as text, a Markdown table or JSON: each line names the heading when it was another. */
function sectionOut({ rows, heading: now }, opts) {
  if (opts.json) return jsonText(rows);
  const words = (r) => (r.note ? `(${r.note})` : `words +${r.words.added} -${r.words.removed}`);
  const as = (r) => (r.heading === null || r.heading === now ? '' : `as "${shown(r.heading)}"`);
  if (!opts.markdown) return rows.map((r) => `${[r.short, r.date, shown(r.author), shown(r.subject), words(r), as(r)].filter(Boolean).join('  ')}\n`).join('');
  const lines = ['| Commit | Date | Author | Subject | Heading | Words |', '|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| \`${r.short}\` | ${r.date} | ${mdCell(r.author)} | ${mdCell(r.subject)} | ${mdCell(r.heading ?? '')} | ${r.note ? mdCell(r.note) : `+${r.words.added} -${r.words.removed}`} |`);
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
  if (opts.section !== undefined) {
    const keep = (row) => since === null || since.has(row.commit);
    const limit = opts.limit === undefined ? Infinity : Number(opts.limit);
    const found = sectionHistory(all, opts.section, { at: (row) => docAt(row, dir), delta: wordDelta, keep, limit });
    if (found.rows) return io.stdout(sectionOut(found, opts)), 0;
    return io.stderr(`${shown(file)}: no section ${shown(opts.section)} at the newest commit${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;
  }
  const picked = all.map((_, i) => i).filter((i) => since === null || since.has(all[i].commit));
  const rows = picked.slice(0, opts.limit === undefined ? undefined : Number(opts.limit)).map((i) => measure(all[i], all[i + 1], dir));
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
\`--markdown\` a table for a pull request.

\`--section #install\` (or a heading's id) tells one section's story: only
the commits that changed that top-level heading and the blocks under it, cut
as \`section\` cuts them, each with its author and the words added and
removed in the section. The heading is followed back through renames, by its
id, else by the closest heading text in the version before, down to the
commit where the section first appears; a row names the heading when it read
otherwise then. It reads at most 500 commits. git runs without a shell. Exit
2 outside a git repository, when no commit holds the file, or when the newest
commit has no such section.`;
