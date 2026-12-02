// SPDX-License-Identifier: Apache-2.0
// `portable-doc upgrade`: write a doc with every field stored under an old name moved to its current name.

import fs from 'node:fs';
import { currentNames } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { printNames } from '../old-names.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9;
export const synopsis = '[file...] [--write] [--check] [--names]';
export const summary = 'move fields stored under old names to their current names';
export const usage = `Usage: portable-doc upgrade [file] [-o out] [--json]
       portable-doc upgrade <file...> --write [--json]
       portable-doc upgrade [file...] --check [--json]
       portable-doc upgrade --names [--json]

Writes the doc with each old field name (a heading's text, a code block's code, ...) moved to its
current name, by the rule every renderer reads it with, so it renders the same. stderr lists each
place it changed, and each value that lost to the current name and was dropped.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --json                print what changed as JSON on stdout (needs -o to a file); with --check or
                        --write: { ok, files: [{ file, changes }], errors: [{ file, message }] },
                        --write adding each file's dropped
  --write               rewrite in place each file that holds old names, and name it
  --check               name each file that holds old names, and each place under it as
                        <file>: <path>: <old> -> <current>, and change nothing
  --names               print each old name as <owner>.<old> -> <current>: <reason> (--json: rows)
A folder stands for every .json file under it, as validate reads it (with --write or --check).
Exit: 0 written, changed or not (with --check: no file holds old names), 1 with --check: some file
does, 2 usage error, unreadable file, bad JSON, not a doc, an output that cannot be written, or a
file whose repeated key or inexact number a rewrite would change (left as it is).`;

export const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json', '--write': 'write', '--check': 'check', '--names': 'names' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const at = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** Each object under `before` whose keys the fold changed: { path, from, to }, the old keys it lost and the new ones it gained. */
export function changes(before, after, path = '', out = []) {
  if (Array.isArray(before) && Array.isArray(after)) before.forEach((x, i) => changes(x, after[i], `${path}/${i}`, out));
  else if (isMap(before) && isMap(after)) {
    const from = Object.keys(before).filter((k) => !Object.hasOwn(after, k));
    const to = Object.keys(after).filter((k) => !Object.hasOwn(before, k));
    if (from.length || to.length) out.push({ path, from, to });
    for (const k of Object.keys(after)) if (Object.hasOwn(before, k)) changes(before[k], after[k], `${path}/${at(k)}`, out);
  }
  return out;
}

/** `doc` as upgrade writes it: { doc, changed, dropped }, `changed` as changes() lists it, `dropped` each value that lost to its current name. */
export function upgraded(doc) {
  const dropped = [];
  const out = currentNames(doc, (d) => dropped.push(d));
  return { doc: out, changed: changes(doc, out), dropped };
}

const changeLine = (name, c) => `${name}: ${c.path}: ${c.to.length ? `${c.from.join(', ')} -> ${c.to.join(', ')}` : `removed ${c.from.join(', ')}`}\n`;
const dropLine = (name, d) => `${name}: ${d.path}: dropped, ${d.field} kept\n`;

/** --write and --check: each file or folder doc that holds old names is rewritten in place, or named. */
async function many(files, opts, io) {
  if (opts.write && opts.check) throw new UsageError('give --write or --check, not both');
  if (opts.output !== undefined) throw new UsageError('--write and --check name files, so they take no -o');
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  const [rows, errors] = [[], []];
  const fail = (name, message) => void (io.stderr(`${name}: ${message}\n`), errors.push({ file: name, message }), (code = 2));
  for (const file of inputs) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure) fail(input.name, parsed.failure.message);
    else if (!isRenderable(parsed.doc)) fail(input.name, 'not a doc: a blocks array or { "blocks": [...] }');
    else {
      const { doc, changed, dropped } = upgraded(parsed.doc);
      if (!changed.length) continue;
      if (opts.check) {
        if (opts.json) rows.push({ file: input.name, changes: changed });
        else io.stdout(`${input.name}: old names\n` + changed.map((c) => changeLine(input.name, c)).join(''));
        code ||= 1;
        continue;
      }
      // An in-place rewrite must not lose a repeated key or round a number the file holds.
      const lossy = lossyAt(input.text);
      if (lossy) {
        fail(input.name, shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`));
        continue;
      }
      try {
        fs.writeFileSync(file, jsonText(doc));
      } catch (error) {
        fail(input.name, `cannot write: ${writeWords(error)}`);
        continue;
      }
      if (opts.json) rows.push({ file: input.name, changes: changed, dropped });
      else {
        io.stderr(changed.map((c) => changeLine(input.name, c)).join('') + dropped.map((d) => dropLine(input.name, d)).join(''));
        io.stdout(`${input.name}: upgraded\n`);
      }
    }
  }
  if (opts.json) io.stdout(jsonText({ ok: code === 0, files: rows, errors }));
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.names) return printNames(files, opts, io);
  if (opts.write || opts.check) return many(files, opts, io);
  if (files.length > 1) throw new UsageError('upgrade takes one file');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (opts.json && output === undefined) throw new UsageError('--json prints to stdout, so the doc needs -o <file>');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const raw = await read(files[0] ?? '-', io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A rewrite must not lose a repeated key or round a number the file holds, as --write refuses too.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const dropped = [];
  const doc = currentNames(input.doc, (d) => dropped.push(d));
  const changed = changes(input.doc, doc);
  const text = jsonText(doc);
  if (output === undefined) io.stdout(text);
  else {
    try {
      fs.writeFileSync(output, text);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  if (opts.json) return io.stdout(jsonText({ changed, dropped })), 0;
  io.stderr(changed.length ? changed.map((c) => changeLine(input.name, c)).join('') + dropped.map((d) => dropLine(input.name, d)).join('') : `${input.name}: no old names\n`);
  return 0;
}

export const readme = `## Upgrade

\`\`\`console
$ npx portable-doc upgrade old.json -o new.json
old.json: /blocks/0: text -> content
old.json: /blocks/2: code -> value
\`\`\`

Writes the doc with each field stored under an old name (a heading's
\`text\`, a code block's \`code\`, the rest of the alias table) moved to its
current name, by the same rule every renderer reads it with, so the doc renders
the same before and after. stderr lists the path of each place it changed, with
the old and new names. Where a field held two values under two names, the one
the renderers read is kept and the other is listed as \`dropped\`. A doc with
no old names is written as it is and says \`no old names\`. \`--json\` prints
\`{ changed, dropped }\` on stdout and needs \`-o\` to a file. \`-o\` never
replaces the input file. A doc with a key repeated in one object, or a number
JSON cannot keep exactly, is left as it is: nothing is written and upgrade names
the line and column. Exit 0 whether or not anything changed; 2 for bad JSON, a
file that is not a doc, a doc a rewrite would change, or an output that cannot
be written.

\`\`\`console
$ npx portable-doc upgrade --check content/
content/old.json: old names
content/old.json: /blocks/0: text -> content
$ npx portable-doc upgrade content/ --write
content/old.json: upgraded
$ npx portable-doc upgrade --check content/
\`\`\`

\`--write\` rewrites in place each file that holds old names, names it on
stdout and lists its changes on stderr; \`--check\` names each such file, and
under it each place with its old and current names, as \`--write\` lists them,
and changes nothing, exiting 1, so a CI step fails on a doc saved with old names. A
folder stands for every \`.json\` file under it, as \`validate\` reads it.
With \`--json\` they print \`{ ok, files: [{ file, changes: [{ path, from, to
}] }], errors: [{ file, message }] }\` instead, \`--write\` adding each file's
\`dropped\`, with the same exit. They take no \`-o\`, cannot be used together,
and \`--write\` needs files, not stdin. \`--write\` leaves a file with a key repeated in one
object, or a number JSON cannot keep exactly, as it is and exits 2.

\`\`\`console
$ npx portable-doc upgrade --names
asciicast.poster -> posterAt: renamed 2026-11-19; poster means an address on every other block
\`\`\`

\`--names\` prints each old name upgrade moves, by owner, with its current
name and why it was renamed; \`--json\` prints them as
\`[{ owner, from, to, reason }]\`. It takes no file.`;
