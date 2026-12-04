// SPDX-License-Identifier: Apache-2.0
// `portable-doc vars`: each var portable-doc.json defines, with its value and how many times the docs use it.

import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { varUses } from '../vars.js';
import { shown } from '../words.js';

export const order = 7.6135;
export const synopsis = '[file or folder...] [--json]';
export const summary = 'list the vars portable-doc.json defines, each with its value and how many times the docs use it';
export const usage = `Usage: portable-doc vars [file or folder...] [--json]

Lists each var portable-doc.json's vars defines, in its order, with its value and how many times
the docs use it as {{name}} in their text and link addresses (never in code). A folder stands for
every .json doc under it; with none given, the working folder. Not stdin: "-" is refused. The
config is the one found from the first file or folder. render, publish, convert, excerpt and feed
fill each {{name}} with its value in what they write; the doc files are never changed. check's
vars check names the rest.
  --json   print a JSON list of { name, value, uses }
Exit: 0 listed, 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  // The config is found from a file's folder, so a doc on stdin has none to count against.
  if (files.includes('-')) throw new UsageError('vars reads files and folders, not stdin');
  const inputs = files.length ? files : ['.'];
  const config = readConfig(isFolder(inputs[0]) ? inputs[0] : path.dirname(path.resolve(inputs[0])));
  const docs = [];
  let failed = false;
  for (const file of inputs.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f]))) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push(input.doc);
  }
  if (failed) return 2;
  const rows = varUses(docs, config?.vars);
  if (opts.json) return io.stdout(jsonText(rows)), 0;
  if (!rows.length) return io.stderr('portable-doc.json sets no vars\n'), 0;
  const width = rows.reduce((w, r) => Math.max(w, shown(r.name).length), 0);
  io.stdout(rows.map((r) => `${shown(r.name).padEnd(width)}  ${shown(r.value)}  (${r.uses} ${r.uses === 1 ? 'use' : 'uses'})\n`).join(''));
  return 0;
}

export const readme = `## Vars

\`\`\`json
{ "vars": { "product": "Acme", "version": "2.3", "support": "help@example.com" } }
\`\`\`

A product name, the current version, a support address or a download link,
written once in \`portable-doc.json\`'s \`vars\` (names of letters, digits and
dashes, each to a string) instead of in hundreds of docs, so a rename or a
release is one edit. Each \`{{name}}\` in a doc's text and link addresses is
filled with its value when \`render\`, \`publish\`, \`convert\`, \`excerpt\` and
\`feed\` write output; the doc file keeps \`{{name}}\`. Code blocks, inline code
and text with a code mark keep \`{{ }}\` as written, \`\\{{name}}\` writes a
literal \`{{name}}\`, and a name the config lacks stays as written. A filled
link address that would be \`javascript:\`, \`data:\` or \`//host\` is refused
and stays as written. \`portable-doc vars docs\` lists each var with its value
and how many times the docs use it (\`--json\`: \`[{ name, value, uses }]\`);
\`check\` names each unknown \`{{name}}\` with the closest var, and notes a var
no doc uses. The playground fills vars when its Settings hold a
\`portable-doc.json\`. \`new --template\`'s own \`{{placeholders}}\` are filled
when the doc is made, so none is left to read as a var (unless
\`--keep-placeholders\` keeps it).`;
