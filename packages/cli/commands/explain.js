// SPDX-License-Identifier: Apache-2.0
// `portable-doc explain`: validate, with each error explained in full.

import { check } from '../check.js';
import { parseArgs } from '../shared.js';

export const order = 2;
export const synopsis = '[file...]';
export const summary = 'the same, with each error explained in full';
export const usage = `Usage: portable-doc explain [file...] [--json | --github | --markdown] [--summary] [--quiet] [--max-errors <n>]

Like validate (a folder checks every .json file under it), with where each error is, what is wrong and the rule it breaks,
in MCP explain's words: the block, slot or table cell and the heading above it, a guess at what was meant,
the block that first holds a duplicate id, and the fix. --json gives them as where, under, guess, first and fix.
Past 1,000 errors in a doc the rest are counted, not listed: "file: N more errors, not listed".
  --json     print the results as JSON
  --github   print each error, explained, as a GitHub Actions annotation
  --markdown print one Markdown report to post on a pull request: a section per invalid doc,
             its errors as a numbered list, then the count of valid and invalid docs
  --summary  end with the doc counts and one line per error code, as validate --summary does
  --quiet    leave out valid docs, as validate --quiet does
  --max-errors <n>  explain at most n errors per doc (1 to 1000), the rest counted
Exit: 0 every doc is valid, 1 some doc is invalid, 2 usage error, unreadable file or bad JSON.`;

export const flags = { '--json': 'json', '--github': 'github', '--markdown': 'markdown', '--summary': 'summary', '--quiet': 'quiet', '--max-errors': 'maxErrors=' };
export { ranges } from '../check.js';

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  return check('explain', files, opts, io);
}

export const readme = `## Explain

\`\`\`console
$ npx portable-doc explain broken.json
broken.json: 2 errors

1. unknown_block_type at /blocks/1/type, in the nope block at /blocks/1
   "nope" is not a PortableDoc block type.
   Refused when a block's type is not in the schema's type enum.
...
\`\`\`

Each error gets the block it sits in, the validator's message and the rule it
breaks, from the "Refused when" column of \`CODES.md\`. \`--json\` adds
\`explanation\` and \`refusedWhen\` to each error; the doc's text in them is
escaped once, by JSON itself. \`--github\` puts each explanation in a GitHub
Actions annotation, titled with its code, as \`validate --github\` does.
\`--markdown\` prints one report to post on a pull request: a \`## file\`
section per invalid doc with its errors as a numbered list, then a line counting
the valid and invalid docs; with no errors it prints "Every doc is valid."
\`--summary\` ends the run with the doc counts and the errors per code, as
\`validate --summary\` does; after \`--markdown\` they come as a bulleted list. \`--quiet\` and \`--max-errors N\` work as they do for \`validate\`.`;
