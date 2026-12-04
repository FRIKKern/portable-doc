// SPDX-License-Identifier: Apache-2.0
// `portable-doc blame <file>`: for each block of a doc, the last git commit that changed its
// content, by block rather than by JSON line. git is read in ../blame-core.js, the walk over
// versions is in ../blame-walk.js, which the MCP blame tool shares.

import path from 'node:path';
import { commits, docAt, git } from '../blame-core.js';
import { blameRows } from '../blame-walk.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 4.2;
export const synopsis = '<file>';
export const summary = 'name the last git commit that changed each block of a doc';
export const usage = `Usage: portable-doc blame <file.json> [--deep] [--section <name>] [--json]

For each top-level block of the doc as last committed, the last commit that changed its content:
short hash, author, date, block path, type and the block's first words. The file's history is
walked oldest to newest, following renames (git log --follow), blocks matched as diff matches them
(by id, else by content) and compared as canonical JSON, so a commit that only re-indents or
reorders keys changes no block. A commit where the file is not a doc is skipped.
  --deep            nested blocks too, each after its top-level block
  --section <name>  only the top-level heading with that id, slug or anchor (#anchor too) and its blocks
  --json            print a JSON list of { path, type, words, commit, short, author, date, subject }
Exit: 0 listed, 2 usage error, not in a git repository, no commit holds a doc there, or a --section the doc has not.`;

export const flags = { '--deep': 'deep', '--section': 'section=', '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one file');
  if (files[0] === '-') throw new UsageError('blame reads a file in a git repository, not stdin');
  const file = files[0];
  const dir = path.dirname(path.resolve(file));
  if (git(['rev-parse', '--is-inside-work-tree'], dir)?.toString().trim() !== 'true') {
    io.stderr(`${shown(file)}: not in a git repository, so it has no history\n`);
    return 2;
  }
  const all = commits(file, dir) ?? [];
  const blamed = blameRows(all.map((row) => ({ commit: row, doc: docAt(row, dir) })), { deep: Boolean(opts.deep), section: opts.section });
  if (!blamed) {
    io.stderr(`${shown(file)}: no commit in this repository holds a doc there\n`);
    return 2;
  }
  if (blamed.missing) {
    io.stderr(`${shown(file)}: ${blamed.missing}\n`);
    return 2;
  }
  const out = blamed.rows.map(({ path: at, type, words, commit: c }) => ({ path: at, type, words, commit: c.commit, short: c.short, author: c.author, date: c.date, subject: c.subject }));
  if (opts.json) io.stdout(jsonText(out));
  else io.stdout(out.map((r) => `${r.short}  ${shown(r.author)}  ${r.date}  ${r.path}  ${shown(r.type)}  ${shown(r.words)}\n`).join(''));
  return 0;
}

export const readme = `## Blame

\`\`\`console
$ npx portable-doc blame guide.json
09d3e5a  Ada  2026-11-20  /blocks/0  heading  Getting started
4f2a9c1  Lin  2026-11-30  /blocks/1  paragraph  Install the CLI with npm and run
09d3e5a  Ada  2026-11-20  /blocks/2  code  npx portable-doc check docs/
\`\`\`

\`blame\` names, for each top-level block of a doc as last committed, the
last commit that changed its content: short hash, author, date, block path,
type and the block's first words. \`git blame\` on the JSON names whoever last
re-indented a line; \`blame\` walks the file's history oldest to newest,
following renames (\`git log --follow\`), matches blocks between versions as
\`diff\` does (by id, else by content) and compares them as canonical JSON, so a
commit that only reformats or reorders keys changes no block. A commit where
the file is not a doc is skipped. \`--deep\` adds nested blocks, each after its
top-level block, \`--section install\` (or \`#install\`) keeps one top-level
heading and its blocks, and \`--json\` prints the rows. git runs without a
shell. Exit 2 outside a git repository, when no commit holds a doc there, or
for a \`--section\` the doc has not.`;
