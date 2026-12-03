// SPDX-License-Identifier: Apache-2.0
// `portable-doc validate`: check docs against the PortableDoc schema.

import { changedDocs, stagedDocs } from '../changed-docs.js';
import { check } from '../check.js';
import { UsageError, parseArgs } from '../shared.js';

export const order = 1;
export const synopsis = '[file...] [--staged]';
export const summary = 'check docs against the PortableDoc schema';
export const usage = `Usage: portable-doc validate [file...] [--json | --github | --format compact] [--summary] [--quiet] [--max-errors <n>] [--no-config]
       portable-doc validate --staged [-- pathspec...] [--json | --github] [--summary]
       portable-doc validate --since <ref> [-- pathspec...] [--json | --github] [--summary]

A folder is checked whole: every .json file under it, dot folders and node_modules skipped.
Prints one line per error: "file: code at /path: message".
Past 1,000 errors in a doc the rest are counted, not listed: "file: N more errors, not listed".
  --json     print the results as JSON
  --github   print each error as a GitHub Actions annotation: ::error file=<file>,title=<code>::<path>: <message>
  --format compact   print one line per error, file:line:col: error validate/code: message, sorted by
             file then line, at the line its block starts on (1:1 when unknown), as check --format compact;
             a file it cannot read or parse is a line too; no "file: ok" lines. Not with --json, --github or --summary
  --staged   check the staged version of each added, copied, modified or renamed .json file,
             read from the git index and named from the current folder; the files given are git pathspecs.
             Nothing staged: no output, exit 0.
  --since <ref>  check the working-tree version of each .json file added, copied, modified or renamed
             since the merge base of <ref> and HEAD, uncommitted edits included, named from the current
             folder; the files given are git pathspecs. Nothing changed: no output, exit 0. Cannot go with --staged.
  --summary  end with "N docs: M valid, K invalid, J unreadable" and one line per error code, most frequent first
  --quiet    leave out valid docs: no "file: ok" lines, and none in --json's files
  --max-errors <n>  list at most n errors per doc (1 to 1000), the rest counted
  --no-config  walk a folder without portable-doc.json's exclude globs
Exit: 0 every doc is valid, 1 some doc is invalid, 2 usage error, unreadable file or bad JSON, --staged or --since outside a git checkout, or an unknown --since ref.`;

export const flags = { '--json': 'json', '--github': 'github', '--format': 'format=', '--staged': 'staged', '--summary': 'summary', '--since': 'since=', '--quiet': 'quiet', '--max-errors': 'maxErrors=', '--no-config': 'noConfig' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.since !== undefined) {
    if (opts.staged) throw new UsageError('--since and --staged cannot be used together');
    const changed = changedDocs(opts.since, files);
    if (changed.error) {
      io.stderr(`portable-doc validate: ${changed.error}\n`);
      return 2;
    }
    return check('validate', [], opts, io, changed.docs);
  }
  if (!opts.staged) return check('validate', files, opts, io);
  const loaded = stagedDocs(files);
  if (!loaded) {
    io.stderr('portable-doc validate: --staged needs a git checkout, and this folder is not in one\n');
    return 2;
  }
  return check('validate', [], opts, io, loaded);
}

export const readme = `## Validate

\`\`\`console
$ npx portable-doc validate notes.json broken.json
notes.json: ok
broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
broken.json: value_not_allowed at /blocks/2/level: 9 is above 6
\`\`\`

A folder stands for every \`.json\` file under it, sorted, skipping dot
folders, \`node_modules\` and symlinked folders, so a CI step needs no glob:

\`\`\`console
$ npx portable-doc validate content/
content/notes.json: ok
content/posts/draft.json: ok
\`\`\`

A folder with no \`.json\` file in it is a usage error (exit 2).

One line per error: \`file: code at /path: message\`. The codes and their rules
are in [\`CODES.md\`](../validate/CODES.md). A doc lists at most
\`MAX_ERRORS\` (1,000) errors, then one line \`file: N more errors, not listed\`.
\`--json\` prints \`{ ok, files: [{ file, ok, errors | error, more }] }\` for
scripts, with \`more\` only when errors were left out. A file that cannot be
loaded has \`error: { kind, message, line, column }\`: \`kind\` is \`"read"\` for
a file that cannot be read or \`"json"\` for bad JSON, and \`line\` and \`column\`
are there only for bad JSON whose place is known.

\`--github\` prints each error as a GitHub Actions annotation, so a pull
request shows it on the file. A file that cannot be loaded gets one annotation,
with its line and column when known; a valid doc prints \`file: ok\`. In the
message \`%\`, CR and LF are escaped, and in \`file\` and \`title\` also \`:\`
and \`,\`, as GitHub's workflow commands ask. It cannot be given with \`--json\`.

\`--format compact\` prints each error as one line,
\`file:line:col: error validate/code: message\`, at the line and column its
block starts on, as \`check --format compact\` does, sorted by file then line,
for vim's quickfix list, \`grep\` and editors' problem matchers. A file that
cannot be read or parsed is a line too (at its bad JSON's line and column, else
1:1), and a valid doc prints nothing. It cannot go with \`--json\`,
\`--github\` or \`--summary\`; exit codes do not change.

\`\`\`console
$ npx portable-doc validate --github content/
content/notes.json: ok
::error file=content/broken.json,title=unknown_block_type::/blocks/1/type: "nope" is not a PortableDoc block type
\`\`\`

\`--summary\` ends a run with the size of the problem: how many docs were
checked and how they fared, then one line per error code, the code met most
often first, with how many errors and in how many docs. The codes count the
listed errors only. \`--json\` adds \`summary: { docs, valid, invalid,
unreadable, codes: [{ code, errors, docs }] }\`; \`--github\` prints it as one
\`::notice\` line, its parts joined by \`; \`. Exit codes do not change.

\`\`\`console
$ npx portable-doc validate --summary content/
content/broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
content/notes.json: ok
2 docs: 1 valid, 1 invalid, 0 unreadable
unknown_block_type 1 in 1 doc
\`\`\`

\`--quiet\` leaves out the \`file: ok\` lines, and valid docs in \`--json\`'s
\`files\`, so a CI log over a big folder shows only the docs that fail.
\`--max-errors N\` (1 to 1000) lists at most N errors per doc, then the
\`file: N more errors, not listed\` line; in \`--json\` it cuts \`errors\` and sets
\`more\`. Both go with \`--github\` and \`--summary\`, and exit codes do not change.

\`\`\`console
$ npx portable-doc validate --quiet content/
content/broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
\`\`\`

Exit codes, the same for \`explain\`:

| Exit | When |
|---|---|
| 0 | every doc is valid |
| 1 | some doc is invalid |
| 2 | a usage error, a file that cannot be read, or bad JSON (with its line and column) |

\`--staged\` checks what git will commit: each added, copied, modified or
renamed \`.json\` file in the index, read from the index, not the working tree,
named by its path from the current folder, as a plain \`validate\` names it.
Files given after \`--\` are git pathspecs. Nothing staged prints nothing and
exits 0; outside a git checkout it exits 2. As a pre-commit hook:

\`\`\`console
$ npx portable-doc validate --staged -- 'docs/*.json'
docs/notes.json: ok
\`\`\`

\`--since <ref>\` does the same for a pull request: each added, copied,
modified or renamed \`.json\` file between the merge base of \`<ref>\` and
\`HEAD\`, uncommitted edits included, read from the working tree and named
from the current folder. Files given after \`--\` are git pathspecs. Nothing
changed prints nothing and exits 0; an unknown ref, or a folder outside a
git checkout, exits 2. It cannot be given with \`--staged\`. In a CI step:

\`\`\`console
$ npx portable-doc validate --github --since origin/main -- 'docs/*.json'
docs/notes.json: ok
\`\`\``;
