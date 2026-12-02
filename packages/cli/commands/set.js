// SPDX-License-Identifier: Apache-2.0
// `portable-doc set`: change fields of one block, found by its block path or id, and keep the doc valid.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { setDoc } from '../set-doc.js';
import { setPath } from '../set-path.js';
import { setType } from '../set-type.js';
import { shown } from '../words.js';
import { getBlock } from './get.js';

export const order = 7.8;
export const synopsis = '<file> <path-or-id> <key=value>...';
export const summary = 'change fields of one block, by its block path or id, if the doc still validates';
export const usage = `Usage: portable-doc set <file> <path-or-id> <key=value>... [-o file | --write]
       portable-doc set <file> <path-or-id> --block <block.json> [-o file | --write]
       portable-doc set --type <type> <file-or-folder>... <key=value>... [--write]
       portable-doc set --doc <file> <key=value>... [-o file | --write]

Finds the block as get finds it (a block path such as /blocks/3, else its id; nested blocks
count) and sets each key to its value. A value that parses as JSON is that JSON (level=3,
ordered=true, items=[...]); anything else is a string (text=Hello there). A dotted key sets a
field inside the block: action.href=... (objects are made when missing), items.2.checked=true
(a whole-number step is an existing list item; a step past the end or through a string exits
2). key= with nothing after it removes the field; type and id cannot be removed. The changed
doc must validate, else its errors are listed and nothing is written. Without -o or --write it
prints the doc.
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
  --block <file>        replace the whole block with the JSON object in this file ("-" reads
                        stdin); it keeps the old id when it has none, and a new id must not
                        clash with another block's; no key=value or --type with it
  --type <type>         set the fields on every block of this type, nested ones too, in each
                        file (a folder reads every .json under it); lists each change, file,
                        block path, key: old -> new, and exits 1 when there is any; --write
                        rewrites each changed doc that still validates (no -o)
  --doc                 set keys on the doc itself, not a block: title=..., meta.<key>=...
                        (meta is made when missing); blocks cannot be set, nor a bare
                        blocks array, which has no keys (exit 2)
Exit: 0 set, 1 no such block (names the nearest path or id) or the changed doc does not
validate, 2 usage error, unreadable file, bad JSON, not a doc, a doc whose repeated key or
inexact number a rewrite would change, or a file that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--write': 'write', '--type': 'type=', '--block': 'block=', '--doc': 'doc' };

/** `key=value` words as [{ key, value }]; value undefined removes the key. Throws UsageError for a bad one. */
export function assignments(words) {
  const out = [];
  for (const word of words) {
    const at = word.indexOf('=');
    if (at <= 0) throw new UsageError(`give each change as key=value, not ${shown(word)}`);
    const key = word.slice(0, at);
    const text = word.slice(at + 1);
    if (text === '' && (key === 'type' || key === 'id')) throw new UsageError(`${key} cannot be removed`);
    let value;
    if (text !== '') {
      try {
        value = JSON.parse(text);
      } catch {
        value = text;
      }
    }
    out.push({ key, value });
  }
  return out;
}

/** Read the --block file: { block } or { failure }, a line for stderr. */
async function readBlock(file, io) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return { failure: `${input.name}: ${input.failure.message}` };
  if (input.doc === null || typeof input.doc !== 'object' || Array.isArray(input.doc)) return { failure: `${input.name}: not a block: give one JSON object` };
  const lossy = lossyAt(raw.text);
  if (lossy) return { failure: `${input.name}: ${shown(`refused, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}` };
  return { block: input.doc };
}

/** Swap every field of `block` for those of `next`, in place so the doc holds it where it was; it keeps its id when `next` has none. */
export function replaceBlock(block, next) {
  const id = block.id;
  for (const field of Object.keys(block)) delete block[field];
  const keep = id !== undefined && !Object.hasOwn(next, 'id');
  // defineProperty, so a key such as __proto__ is an own field, as JSON.parse makes it.
  const put = (field, value) => Object.defineProperty(block, field, { value, enumerable: true, writable: true, configurable: true });
  if (keep && !Object.hasOwn(next, 'type')) put('id', id);
  for (const [field, value] of Object.entries(next)) {
    put(field, value);
    if (keep && field === 'type') put('id', id);
  }
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.block !== undefined) {
    if (opts.type !== undefined) throw new UsageError('--block replaces one block, so it takes no --type');
    if (files.length !== 2) throw new UsageError('--block replaces the whole block, so give a file and a block path or id, and no key=value');
    if (opts.block === '-' && files[0] === '-') throw new UsageError('give the doc or the block on stdin, not both');
    if (opts.block === '-' && io.stdinIsTTY) throw new UsageError('give a block file, or pipe a block to stdin');
  }
  const onDoc = Boolean(opts.doc);
  if (onDoc && (opts.type !== undefined || opts.block !== undefined)) throw new UsageError('--doc sets keys on the doc itself, so it takes no --type or --block');
  if (onDoc && files.length < 2) throw new UsageError('give a file ("-" for stdin) and at least one key=value');
  if (opts.type !== undefined) {
    if (opts.output !== undefined) throw new UsageError('-o writes one file; --type changes many, so give --write or neither');
    // The key=value words come last; every word before them is a file or folder.
    let at = files.length;
    while (at > 0 && files[at - 1].includes('=')) at--;
    if (at === files.length) throw new UsageError('give at least one key=value');
    return setType(opts.type, files.slice(0, at), assignments(files.slice(at)), { write: Boolean(opts.write) }, io);
  }
  if (!onDoc && opts.block === undefined && files.length < 3) throw new UsageError('give a file ("-" for stdin), a block path or id, and at least one key=value');
  const [file, key, ...words] = onDoc ? [files[0], null, ...files.slice(1)] : files;
  if (key === '') throw new UsageError('give a block path or id');
  const changes = opts.block === undefined ? assignments(words) : [];
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write && file === '-') throw new UsageError('--write rewrites a file, so it needs a file, not stdin');
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  const next = opts.block === undefined ? null : await readBlock(opts.block, io);
  if (next?.failure) return io.stderr(`${next.failure}\n`), 2;
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const found = onDoc ? { ...setDoc(input.doc, changes), path: 'the doc' } : getBlock(Array.isArray(input.doc) ? input.doc : input.doc.blocks, key);
  if (found.error) return io.stderr(`${input.name}: ${found.error}\n`), 2;
  if (!onDoc && !found.block) {
    const what = key.startsWith('/') ? 'no block at' : 'no block with id';
    return io.stderr(`${input.name}: ${what} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 1;
  }
  if (next) replaceBlock(found.block, next.block);
  for (const { key: field, value } of onDoc ? [] : changes) {
    const error = setPath(found.block, field, value);
    if (error) return io.stderr(`${input.name}: ${error}\n`), 2;
  }
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not changed, the doc would not validate\n`), 1;
  }
  if (output === null) return io.stdout(jsonText(input.doc)), 0;
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${shown(output)}: ${next ? 'replaced' : 'set'} ${onDoc ? found.path : shown(found.path)}\n`);
  return 0;
}

export const readme = `## Set

\`\`\`console
$ npx portable-doc set guide.json /blocks/0 level=3 --write
guide.json: set /blocks/0
$ npx portable-doc set guide.json install level=9
guide.json: value_not_allowed at /blocks/4/level: 9 is above 6
guide.json: not changed, the doc would not validate
\`\`\`

One block's fields, by the block path \`outline\`, \`lint\` and \`validate\`
print or by its id, found as \`get\` finds it: for a script or an agent that
has the path and wants to fix that block without \`jq\`. A value that parses as
JSON is that JSON (\`level=3\`, \`ordered=true\`, \`items=[...]\`); anything else
is a string (\`text=Hello there\`). A dotted key sets a field inside the block:
\`action.href=...\` (objects are made when missing) or \`items.2.checked=true\` (a
whole-number step is an existing list item; a step past the end or through a
string exits 2, naming it). \`key=\` with nothing after it removes the
field; \`type\` and \`id\` cannot be removed. The changed doc must validate, else
its errors are listed, nothing is written and it exits 1. Without \`-o\` or
\`--write\` it prints the doc; \`--write\` rewrites the file, laid out as
\`format\` lays it out. Exit 1 also when the block is not there (naming the
nearest path or id), 2 for a usage error, an unreadable file, bad JSON, a file
that is not a doc, a doc whose repeated key or inexact number a rewrite would
change, or a file that cannot be written.

\`set --type code docs language=js\` sets the fields on every block of that type,
nested ones too, in each file given (a folder reads every \`.json\` under it).
It lists each change (file, block path, \`key: old -> new\`) and exits 1 when
there is any; with \`--write\` it rewrites each changed file and exits 0. A doc
that would no longer validate is refused with its errors and left as it is
(exit 1); the others are still written. An unknown type exits 2 naming the
nearest one; \`-o\` is refused with \`--type\`. A dotted key works as it does for
one block, in each block of the type.

\`set guide.json intro --block callout.json --write\` replaces the whole block
with the JSON object in the file (\`--block -\` reads stdin): for a regenerated
table or a translated paragraph, or to change a block's type or nested
content. The new block keeps the old id when it has none, so links and later
edits by id still work; a different id is allowed but must not clash with
another block's. The doc must still validate, else nothing is written (exit 1).
\`--block\` takes no \`key=value\` and no \`--type\` (exit 2).

\`set --doc guide.json title="Install guide" meta.lang=nb meta.tags='["setup"]'\`
sets keys on the doc itself rather than a block: \`title\`, and \`meta.<key>\` for
any key (\`meta\` is made when missing); \`key=\` removes one. \`blocks\` cannot be
set this way, and a bare blocks array has no keys to set (exit 2). The doc must
still validate, else nothing is written, and \`-o\` and \`--write\` work as for a block.`;
