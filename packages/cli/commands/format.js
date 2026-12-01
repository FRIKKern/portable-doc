// SPDX-License-Identifier: Apache-2.0
// `portable-doc format`: lay a doc's JSON out one way, two-space indent and a final newline, keys in their order
// (with --canonical: each block's type and id first, the envelope's title, meta and blocks first).

import fs from 'node:fs';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { UsageError, jsonText, parseArgs, parseDoc, readUtf8, readWords, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';

export const order = 1.5;
export const synopsis = '[file...] [--write] [--check] [--canonical]';
export const summary = "lay a doc's JSON out one way, or list the files that are not";
export const usage = `Usage: portable-doc format [file]
       portable-doc format <file...> --write
       portable-doc format [file...] --check

Lays the JSON out as two-space indented JSON with a final newline, keys in their order.
With no flag it prints the one doc to stdout. A folder stands for every .json file under it,
as validate reads it.
  --write       rewrite each file that is not laid out that way, and name it
  --check       name each file that is not laid out that way, and change nothing
  --canonical   also order keys: each block's type, id, then the rest in their order (nested
                blocks too, inline nodes untouched), and the envelope's title, meta, blocks, then
                the rest. Values never change, only key order.
Exit: 0 done (with --check: every file is laid out), 1 with --check: some file is not, 2 usage error,
unreadable file, bad JSON (with its line and column), a file that cannot be written, or a file
whose repeated key or inexact number a rewrite would change (it is left as it is).`;

const flags = { '--write': 'write', '--check': 'check', '--canonical': 'canonical' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Put `keys` (those `o` has) first in `o`, the rest after in their order. Values stay; integer-like keys stay first, as JSON objects keep them. */
function keysFirst(o, keys) {
  const entries = Object.entries(o);
  const front = keys.flatMap((k) => entries.filter(([key]) => key === k));
  const rest = entries.filter(([key]) => !keys.includes(key));
  for (const [k] of entries) delete o[k];
  // defineProperty, so a "__proto__" key stays an own key, as JSON.parse made it.
  for (const [k, v] of [...front, ...rest]) Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}

/** The doc with each block's keys type, id first and the envelope's title, meta, blocks first, in place. */
export function canonical(doc) {
  const blocks = [];
  eachBlock(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [], (b) => blocks.push(b));
  for (const b of blocks) keysFirst(b, ['type', 'id']);
  if (isMap(doc)) keysFirst(doc, ['title', 'meta', 'blocks']);
  return doc;
}

/** One input's text and its laid-out form: { name, text, laid } or { name, failure }. */
async function lay(file, io, opts) {
  const name = file === '-' ? '<stdin>' : shown(file);
  let text;
  try {
    text = file === '-' ? await io.readStdin() : readUtf8(file);
  } catch (error) {
    return { name, failure: { message: readWords(error) } };
  }
  const body = text.replace(/^\uFEFF/, '');
  const parsed = parseDoc(name, body);
  if (parsed.failure) return parsed;
  // Layout only: a file whose keys or numbers JSON.parse would not keep as written is refused, never rewritten.
  const lossy = lossyAt(body);
  if (lossy) return { name, failure: { message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  return { name, file, text, laid: jsonText(opts.canonical ? canonical(parsed.doc) : parsed.doc) };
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
    const input = await lay(file, io, opts);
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
usage error, and so is \`--write\` on stdin. Format changes only the layout,
never a value: a file with a key repeated in one object, or a number JSON cannot
keep exactly (such as an integer past 2^53), is refused with its line and
column and left as it is.

\`--canonical\` also orders keys, so a diff shows changes and not moves: each
block's \`type\` and \`id\` come first, then its other keys in their order, nested
blocks too (inline nodes are left as they are), and the envelope's \`title\`,
\`meta\` and \`blocks\` come first. Only key order changes, never a value. With
\`--check\` it names each file whose keys are not in that order.

| Exit | When |
|---|---|
| 0 | done; with \`--check\`, every file is laid out |
| 1 | with \`--check\`, some file is not |
| 2 | a usage error, a file that cannot be read or written, bad JSON (with its line and column), or a repeated key or inexact number |`;
