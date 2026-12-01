// SPDX-License-Identifier: Apache-2.0
// `portable-doc validate`: check docs against the PortableDoc schema.

import { spawnSync } from 'node:child_process';
import { check } from '../check.js';
import { parseArgs, parseDoc, readWords, utf8Text } from '../shared.js';
import { shown } from '../words.js';

export const order = 1;
export const synopsis = '[file...] [--staged]';
export const summary = 'check docs against the PortableDoc schema';
export const usage = `Usage: portable-doc validate [file...] [--json | --github] [--summary]
       portable-doc validate --staged [-- pathspec...] [--json | --github] [--summary]

A folder is checked whole: every .json file under it, dot folders and node_modules skipped.
Prints one line per error: "file: code at /path: message".
Past 1,000 errors in a doc the rest are counted, not listed: "file: N more errors, not listed".
  --json     print the results as JSON
  --github   print each error as a GitHub Actions annotation: ::error file=<file>,title=<code>::<path>: <message>
  --staged   check the staged version of each added, copied, modified or renamed .json file,
             read from the git index; the files given are git pathspecs. Nothing staged: no output, exit 0.
  --summary  end with "N docs: M valid, K invalid, J unreadable" and one line per error code, most frequent first
Exit: 0 every doc is valid, 1 some doc is invalid, 2 usage error, unreadable file or bad JSON, or --staged outside a git checkout.`;

const flags = { '--json': 'json', '--github': 'github', '--staged': 'staged', '--summary': 'summary' };

const git = (args) => spawnSync('git', args, { maxBuffer: 1 << 30 });

/** The staged .json files under `pathspecs`, each read from the index: { name, doc } or { name, failure }; null outside a git checkout. */
function stagedDocs(pathspecs) {
  if (git(['rev-parse', '--is-inside-work-tree']).stdout?.toString().trim() !== 'true') return null;
  const listed = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', '--', ...pathspecs]);
  if (listed.status !== 0) return null;
  const paths = listed.stdout.toString('utf8').split('\0').filter((p) => p.endsWith('.json'));
  return paths.map((p) => {
    const name = shown(p);
    // Paths from diff are relative to the top of the checkout, as ":path" is.
    const blob = git(['show', `:${p}`]);
    if (blob.status !== 0) return { name, failure: { kind: 'read', message: 'cannot be read from the git index' } };
    try {
      return parseDoc(name, utf8Text(blob.stdout).replace(/^\uFEFF/, ''));
    } catch (error) {
      return { name, failure: { kind: 'read', message: readWords(error) } };
    }
  });
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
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

Exit codes, the same for \`explain\`:

| Exit | When |
|---|---|
| 0 | every doc is valid |
| 1 | some doc is invalid |
| 2 | a usage error, a file that cannot be read, or bad JSON (with its line and column) |

\`--staged\` checks what git will commit: each added, copied, modified or
renamed \`.json\` file in the index, read from the index, not the working tree,
named by its path from the top of the checkout. Files given after \`--\` are
git pathspecs. Nothing staged prints nothing and exits 0; outside a git
checkout it exits 2. As a pre-commit hook:

\`\`\`console
$ npx portable-doc validate --staged -- 'docs/*.json'
docs/notes.json: ok
\`\`\``;
