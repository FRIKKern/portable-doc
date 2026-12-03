// SPDX-License-Identifier: Apache-2.0
// `portable-doc format`: lay a doc's JSON out one way, two-space indent and a final newline, keys in their order
// (with --canonical: each block's type and id first, the envelope's title, meta and blocks first).

import fs from 'node:fs';
import { canonical } from '../canonical.js';
import { pickedFiles } from '../changed-docs.js';
import { isFolder, jsonFiles } from '../check.js';
import { firstDiff } from '../format-diff.js';
import { indentUnit, laidWith } from '../format-indent.js';
import { lossyAt } from '../json.js';
import { UsageError, inputName, parseArgs, parseDoc, readUtf8, readWords, stdinAs, stdinText, utf8Text, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 1.5;
export const synopsis = '[file...] [--write] [--check] [--staged] [--since <ref>] [--canonical] [--lines] [--indent <n>]';
export const summary = "lay a doc's JSON out one way, or list the files that are not";
export const usage = `Usage: portable-doc format [file]
       portable-doc format --stdin-filename <path> [--check] [options]
       portable-doc format <file...> --write
       portable-doc format [file...] --check
       portable-doc format --check | --write --staged [-- pathspec...]
       portable-doc format --check | --write --since <ref> [-- pathspec...]

Lays the JSON out as two-space indented JSON with a final newline, keys in their order.
With no flag it prints the one doc to stdout. A folder stands for every .json file under it,
as validate reads it.
  --write       rewrite each file that is not laid out that way, and name it
  --check       name each file that is not laid out that way, and change nothing
  --staged      only the staged .json files, as validate --staged picks them; --check reads each
                from the git index, --write rewrites it in the working tree, to be added again
  --since <ref>  only the .json files changed since the merge base of <ref> and HEAD, as validate
                --since picks them. Both take git pathspecs, not files; nothing changed is exit 0
  --canonical   also order keys: each block's type, id, then the rest in their order (nested
                blocks too, inline nodes untouched), and the envelope's title, meta, blocks, then
                the rest. Values never change, only key order.
  --lines       lay each top-level block out as one line of compact JSON, and each envelope key too
  --indent <n>  indent by 2 spaces (the default), 4 spaces, or tab; --lines indents only its wrapper
  --stdin-filename <path>  read the doc from stdin (at most 32 MiB) but name it <path> in the output;
                the file at <path> is not read or written: the doc goes to stdout. Takes no file;
                cannot go with --write, --staged or --since
Exit: 0 done (with --check: every file is laid out), 1 with --check: some file is not, 2 usage error,
--staged or --since outside a git checkout, an unknown --since ref, unreadable file, bad JSON
(with its line and column), a file that cannot be written, or a file
whose repeated key or inexact number a rewrite would change (it is left as it is).`;

export const flags = { '--write': 'write', '--check': 'check', '--canonical': 'canonical', '--lines': 'lines', '--indent': 'indent=', '--staged': 'staged', '--since': 'since=', '--stdin-filename': 'stdinFilename=' };

export { canonical };

/** One input's text and its laid-out form: { name, text, laid } or { name, failure }; `staged`, the file as git gave it. */
async function lay(file, io, opts, staged) {
  const name = staged ? staged.name : inputName(file, io);
  if (staged?.failure) return { name, failure: staged.failure };
  let text;
  try {
    text = staged ? utf8Text(staged.bytes) : file === '-' ? await stdinText(io) : readUtf8(file);
  } catch (error) {
    return { name, failure: { message: readWords(error) } };
  }
  const body = text.replace(/^\uFEFF/, '');
  const parsed = parseDoc(name, body);
  if (parsed.failure) return parsed;
  // Layout only: a file whose keys or numbers JSON.parse would not keep as written is refused, never rewritten.
  const lossy = lossyAt(body);
  if (lossy) return { name, failure: { message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  return { name, file, text, laid: laidWith(opts.canonical ? canonical(parsed.doc) : parsed.doc, opts.unit, opts.lines) };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  ({ io } = stdinAs(opts, files, io, { write: '--write', staged: '--staged', since: '--since' }));
  opts.unit = indentUnit(opts.indent);
  if (opts.write && opts.check) throw new UsageError('give --write or --check, not both');
  const picking = opts.staged || opts.since !== undefined;
  if (picking && !opts.write && !opts.check) throw new UsageError('--staged and --since go with --check or --write');
  // --staged --check reads what git will commit, from the index; --write rewrites the working tree.
  let inputs;
  if (picking) {
    const picked = pickedFiles(opts, files);
    if (picked.error) return io.stderr(`portable-doc format: ${picked.error}\n`), 2;
    inputs = picked.files.map((f) => (opts.staged && opts.check ? { file: f.file, staged: f } : { file: f.file }));
  } else {
    if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
    inputs = (files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-']).map((file) => ({ file }));
    if (inputs.filter((i) => i.file === '-').length > 1) throw new UsageError('stdin can be read only once');
    if (!opts.write && !opts.check && (inputs.length !== 1 || files.some((f) => f !== '-' && isFolder(f)))) throw new UsageError('format prints one file; give --write or --check for more');
  }
  let code = 0;
  for (const { file, staged } of inputs) {
    const input = await lay(file, io, opts, staged);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      code = 2;
    } else if (!opts.write && !opts.check) io.stdout(input.laid);
    else if (input.text === input.laid) continue;
    else if (opts.check) {
      const d = firstDiff(input.text, input.laid);
      io.stdout(`${input.name}: not formatted\n  line ${d.line}: has ${d.have}, want ${d.want}\n`);
      code ||= 1;
    } else {
      try {
        fs.writeFileSync(input.file, input.laid);
        io.stdout(`${input.name}: formatted${opts.staged ? '; git add it to commit the change' : ''}\n`);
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
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format content/ --write
content/notes.json: formatted
$ npx portable-doc format --check content/
\`\`\`

Lays a doc's JSON out one way: two-space indent, a final newline, keys in the
order the file has them, and no byte order mark. With no flag it prints the one
doc to stdout. \`--write\` rewrites each file that is not laid out that way and
names it; \`--check\` names each such file and changes nothing, so a CI step
fails on a doc someone saved by hand, and shows the first line that differs, as
the file has it and as format would write it (cut to 80 characters). A folder
stands for every \`.json\` file under it, as \`validate\` reads it. \`--write\` and
\`--check\` together are a usage error, and so is \`--write\` on stdin. Format
changes only the layout, never a value: a file with a key repeated in one
object, or a number JSON cannot keep exactly (such as an integer past 2^53), is
refused with its line and column and left as it is.

\`--canonical\` also orders keys, so a diff shows changes and not moves: each
block's \`type\` and \`id\` come first, then its other keys in their order, nested
blocks too (inline nodes are left as they are), and the envelope's \`title\`,
\`meta\` and \`blocks\` come first. Only key order changes, never a value. With
\`--check\` it names each file whose keys are not in that order.

\`--lines\` writes each top-level block as one line of compact JSON inside the
\`blocks\` array, and each other envelope key, such as \`title\` and \`meta\`, as
one line, so a git diff shows one changed line per edited block. The JSON
parses to the same value. \`--check --lines\` and \`--write --lines\` check or
write that layout, and \`--canonical\` still orders the keys first.

\`--indent 4\` or \`--indent tab\` lays the JSON out with four spaces or a tab per
level instead of two (\`--indent 2\`, the default), so a repo whose JSON style is
four spaces can run \`format --check --indent 4\` in CI; \`--write\` writes that
indentation. With \`--lines\` each block stays one line and only the wrapper is
indented. Any other value is a usage error.

\`--staged\` and \`--since <ref>\` take only the docs that changed, picked as
\`validate --staged\` and \`validate --since\` pick them, with \`--check\` or
\`--write\`; the files given after \`--\` are git pathspecs, and nothing changed
prints nothing and exits 0. \`--check --staged\` reads each staged doc from the
git index, so it checks what the commit will hold; \`--write --staged\`
rewrites the file in the working tree and says to \`git add\` it again. \`hook
install --format\` puts \`format --check --staged\` in the pre-commit hook.

\`\`\`console
$ npx portable-doc format --check --staged
docs/notes.json: not formatted
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format --write --staged
docs/notes.json: formatted; git add it to commit the change
\`\`\`

| Exit | When |
|---|---|
| 0 | done; with \`--check\`, every file is laid out |
| 1 | with \`--check\`, some file is not |
| 2 | a usage error, a file that cannot be read or written, bad JSON (with its line and column), a repeated key or inexact number, \`--staged\` or \`--since\` outside a git checkout, or an unknown \`--since\` ref |`;
