// SPDX-License-Identifier: Apache-2.0
// `portable-doc history <file>`: each git commit that changed a doc, newest first, renames followed,
// with the words added and removed and the top-level blocks added, removed, moved and changed,
// counted as ../history-core.js counts them; --section follows one heading's section instead.
// git runs directly, with no shell.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { measurePair, sectionRows, versionOf } from '../history-core.js';
import { parseJson } from '../json.js';
import { UsageError, jsonText, number, parseArgs, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOC_BYTES } from './rename.js';

export const order = 4.1;
const MAX_COMMITS = 500;
export const synopsis = '<file>';
export const summary = 'list the git commits that changed a doc, with words and blocks added and removed';
export const usage = `Usage: portable-doc history <file.json> [--section <#anchor | id>] [--limit N] [--since <date>] [--json | --markdown]

Each git commit that changed the doc, newest first, following renames (git log --follow): its
short hash, date, subject, words added and removed, and top-level blocks added (+), removed (-),
moved (>) and changed (~) against the commit before, blocks matched as diff matches them (by id,
else by content). A commit where the file is not valid JSON or not a doc gets a note instead.
  --section <key>   list only the commits that changed one top-level heading's section, cut as
                    section cuts it, with its words added and removed and the commit's author; the
                    heading is followed back through a rename by its id, else by diff's block match,
                    else by the closest heading text, and the list stops where the section first
                    appears. At most ${MAX_COMMITS} commits are read, each version at most 32 MiB
  --limit N         list at most the N newest commits
  --since <date>    list only commits since the date (anything git log --since takes)
  --json            print a JSON list of { commit, short, author, date, subject, path, words, blocks, note }
                    (with --section: { commit, short, author, date, subject, path, heading, words })
  --markdown        print a Markdown table for a pull request
Exit: 0 listed, 2 usage error, not in a git repository, no commit holds the file or the newest
version has no such section.`;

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

/** The commits that changed `file`, newest first: [{ commit, short, author, date, subject, path }], path from the repository's root. */
function commits(file, dir, since) {
  const out = git(['log', '--follow', '--name-only', `--format=${RS}%H${US}%h${US}%an${US}%as${US}%s`, ...(since ? [`--since=${since}`] : []), '--', `./${path.basename(file)}`], dir);
  if (out === null) return null;
  let newer = null; // a commit that names no path (a merge) holds the file under the newer row's path
  return out.toString().split(RS).filter(Boolean).map((record) => {
    const [head, ...names] = record.split('\n');
    const [commit, short, author, date, subject] = head.split(US);
    newer = names.find((n) => n !== '') ?? newer;
    return { commit, short, author, date, subject, path: newer };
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
  return versionOf(parsed.value);
}

/** One history row: the commit with its words and blocks against the commit before, or a note. */
function measure(row, before, dir) {
  return { ...row, ...measurePair(docAt(before, dir), docAt(row, dir), 'commit') };
}

/**
 * The commits (newest first, at most MAX_COMMITS read) that changed the section `key` names in the newest
 * version: rows with the section's heading and words added and removed, the last where it first appears.
 * Versions that are not docs are passed over. { rows } or { near } when the newest doc has no such section.
 */
function sectionHistory(all, key, dir) {
  const versions = all.slice(0, MAX_COMMITS).map((row) => ({ row, doc: docAt(row, dir) })).filter((v) => !v.doc.note);
  // Past the commits read, the oldest one read is not where the section first appears.
  return sectionRows(versions, key, all.length > MAX_COMMITS);
}

const counts = (r) => (r.note ? `(${r.note})` : `words +${r.words.added} -${r.words.removed}  blocks +${r.blocks.added} -${r.blocks.removed} >${r.blocks.moved} ~${r.blocks.changed}`);
const mdCell = (s) => shown(s).replace(/[\\|`*_[\]<>]/g, '\\$&');

function sectionMarkdown(rows) {
  const lines = ['| Commit | Date | Author | Subject | Words |', '|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| \`${r.short}\` | ${r.date} | ${mdCell(r.author)} | ${mdCell(r.subject)} | +${r.words.added} -${r.words.removed} |`);
  return `${lines.join('\n')}\n`;
}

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
  const limit = number('--limit', opts.limit);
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
    const found = sectionHistory(all, opts.section, dir);
    if (found.rows === undefined) {
      io.stderr(`${shown(file)}: no section ${shown(opts.section)} in its newest version${found.near ? `\nDid you mean ${shown(found.near)}?` : ''}\n`);
      return 2;
    }
    if (found.capped) io.stderr(`${shown(file)}: read the ${MAX_COMMITS} newest commits of ${all.length}\n`);
    const rows = found.rows.filter((r) => since === null || since.has(r.commit)).slice(0, limit);
    if (opts.json) io.stdout(jsonText(rows));
    else if (opts.markdown) io.stdout(sectionMarkdown(rows));
    else io.stdout(rows.map((r) => `${r.short}  ${r.date}  ${shown(r.author)}  ${shown(r.subject)}  words +${r.words.added} -${r.words.removed}\n`).join(''));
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

\`\`\`console
$ npx portable-doc history guide.json --section '#installation'
7c41d0e  2026-12-01  Writer  Rename Install, add the Windows steps  words +9 -2
5e2a118  2026-11-24  Editor  Pin the Node version  words +3 -1
09d3e5a  2026-11-20  Writer  First draft  words +18 -0
\`\`\`

\`--section #anchor\` (or a heading's id) tells one section's story: only the
commits that changed the blocks under that top-level heading, cut as
\`section\` cuts it, with the words added and removed in it and the commit's
author. The heading is followed back through a rename by its id, else by the
block \`diff\` pairs with it, else by the closest heading text, and the list
stops at the commit where the section first appears. At most ${MAX_COMMITS} commits
are read, each version at most 32 MiB.`;
