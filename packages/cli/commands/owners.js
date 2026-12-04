// SPDX-License-Identifier: Apache-2.0
// `portable-doc owners [folder]`: each doc with the owners portable-doc.json's owners gives it, or only the docs with none.

import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { ownersOf } from '../owners.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 8.83;
export const synopsis = '[folder] [--unowned] [--json]';
export const summary = "list each doc with the owners portable-doc.json's owners give it, or the docs with none";
export const usage = `Usage: portable-doc owners [folder] [--unowned] [--json]

Lists every .json doc under the folder (default the working one, portable-doc.json's exclude globs
left out) with its owners: the owners of the last entry in portable-doc.json's owners whose path glob
matches the doc or a folder on it, as CODEOWNERS reads. One line each, file: owner, owner, or
file: (none). Owners are shown as written; nothing is looked up. It writes nothing.
  --unowned  list only the docs no entry matches, one file per line
  --json     print a JSON list of { file, owners }, owners [] for none
Exit: 0 listed, 2 usage error or a portable-doc.json its reader refuses.`;

export const flags = { '--unowned': 'unowned', '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('give one folder');
  const folder = files[0] ?? '.';
  if (folder === '-' || !isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder`);
  const config = readConfig(folder);
  const whose = ownersOf(config);
  const rows = jsonFiles(folder, config).map((file) => ({ file: shown(file), owners: whose(file) }));
  const listed = opts.unowned ? rows.filter((r) => !r.owners.length) : rows;
  if (opts.json) io.stdout(jsonText(listed));
  else io.stdout(listed.map((r) => (opts.unowned ? `${r.file}\n` : `${r.file}: ${r.owners.length ? r.owners.map(shown).join(', ') : '(none)'}\n`)).join(''));
  return 0;
}

export const readme = `## Owners

\`\`\`console
$ npx portable-doc owners docs/
docs/api/auth.json: security-team
docs/api/users.json: api-team
docs/intro.json: (none)
\`\`\`

In a shared docs folder nobody knows who owns a broken page. The \`owners\`
key of \`portable-doc.json\` says so, as CODEOWNERS does: a list of entries
such as \`{ "path": "docs/api/**", "owners": ["api-team"] }\`, each path a
glob from the file's folder read as \`exclude\` reads it (a doc, or a folder
on its path), and the last matching entry wins. \`portable-doc owners\`
lists each doc under a folder with its owners, \`--unowned\` only the docs
with none, \`--json\` as \`{ file, owners }\`. \`check --by-owner\` and
\`lint --by-owner\` group the problem lines under each owner, then
Unowned, with counts; \`check --owner api-team\` checks only that owner's
docs and exits by their problems; \`check --json\` gives each problem its
\`owners\`; and \`report\` adds an Owners table (owner, docs, problems,
words). Owners are shown as written: nothing is looked up or sent anywhere.`;
