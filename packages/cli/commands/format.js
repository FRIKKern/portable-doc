// SPDX-License-Identifier: Apache-2.0
// `portable-doc format`: lay a doc's JSON out one way, two-space indent and a final newline, keys in their order.

import fs from 'node:fs';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, parseArgs, parseDoc, readUtf8, readWords, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 1.5;
export const synopsis = '[file...] [--write] [--check]';
export const summary = "lay a doc's JSON out one way, or list the files that are not";
export const usage = `Usage: portable-doc format [file]
       portable-doc format <file...> --write
       portable-doc format [file...] --check

Lays the JSON out as two-space indented JSON with a final newline, keys in their order.
With no flag it prints the one doc to stdout. A folder stands for every .json file under it,
as validate reads it.
  --write   rewrite each file that is not laid out that way, and name it
  --check   name each file that is not laid out that way, and change nothing
Exit: 0 done (with --check: every file is laid out), 1 with --check: some file is not, 2 usage error,
unreadable file, bad JSON (with its line and column), or a file that cannot be written.`;

const flags = { '--write': 'write', '--check': 'check' };

/** One input's text and its laid-out form: { name, text, laid } or { name, failure }. */
async function lay(file, io) {
  const name = file === '-' ? '<stdin>' : shown(file);
  let text;
  try {
    text = file === '-' ? await io.readStdin() : readUtf8(file);
  } catch (error) {
    return { name, failure: { message: readWords(error) } };
  }
  const parsed = parseDoc(name, text.replace(/^\uFEFF/, ''));
  return parsed.failure ? parsed : { name, file, text, laid: jsonText(parsed.doc) };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.write && opts.check) throw new UsageError('give --write or --check, not both');
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!opts.write && !opts.check && (inputs.length !== 1 || files.some((f) => f !== '-' && isFolder(f)))) throw new UsageError('format prints one file; give --write or --check for more');
  let code = 0;
  for (const file of inputs) {
    const input = await lay(file, io);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      code = 2;
    } else if (!opts.write && !opts.check) io.stdout(input.laid);
    else if (input.text === input.laid) continue;
    else if (opts.check) {
      io.stdout(`${input.name}: not formatted\n`);
      code ||= 1;
    } else {
      try {
        fs.writeFileSync(input.file, input.laid);
        io.stdout(`${input.name}: formatted\n`);
      } catch (error) {
        io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
        code = 2;
      }
    }
  }
  return code;
}

export const readme = `## Format

\`\`\`console
$ npx portable-doc format --check content/
content/notes.json: not formatted
$ npx portable-doc format content/ --write
content/notes.json: formatted
$ npx portable-doc format --check content/
\`\`\`

Lays a doc's JSON out one way: two-space indent, a final newline, keys in the
order the file has them, and no byte order mark. With no flag it prints the one
doc to stdout. \`--write\` rewrites each file that is not laid out that way and
names it; \`--check\` names each such file and changes nothing, so a CI step
fails on a doc someone saved by hand. A folder stands for every \`.json\` file
under it, as \`validate\` reads it. \`--write\` and \`--check\` together are a
usage error, and so is \`--write\` on stdin.

| Exit | When |
|---|---|
| 0 | done; with \`--check\`, every file is laid out |
| 1 | with \`--check\`, some file is not |
| 2 | a usage error, a file that cannot be read or written, or bad JSON (with its line and column) |`;
