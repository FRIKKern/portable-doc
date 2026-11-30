// SPDX-License-Identifier: Apache-2.0
// `portable-doc upgrade`: write a doc with every field stored under an old name moved to its current name.

import fs from 'node:fs';
import { currentNames } from '@portable-doc/text';
import { UsageError, isRenderable, jsonText, load, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9;
export const synopsis = '[file]';
export const summary = 'move fields stored under old names to their current names';
export const usage = `Usage: portable-doc upgrade [file] [-o out] [--json]

Writes the doc with each old field name (a heading's text, a code block's code, ...) moved to its
current name, by the rule every renderer reads it with, so it renders the same. stderr lists each
place it changed, and each value that lost to the current name and was dropped.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --json                print what changed as JSON on stdout (needs -o to a file)
Exit: 0 written, changed or not, 2 usage error, unreadable file, bad JSON, not a doc, or an output
that cannot be written.`;

const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json' };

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

const changeLine = (name, c) => `${name}: ${c.path}: ${c.to.length ? `${c.from.join(', ')} -> ${c.to.join(', ')}` : `removed ${c.from.join(', ')}`}\n`;
const dropLine = (name, d) => `${name}: ${d.path}: dropped, ${d.field} kept\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('upgrade takes one file');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (opts.json && output === undefined) throw new UsageError('--json prints to stdout, so the doc needs -o <file>');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const dropped = [];
  const doc = currentNames(input.doc, (d) => dropped.push(d));
  const changed = changes(input.doc, doc);
  const text = `${JSON.stringify(doc, null, 2)}\n`;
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
replaces the input file. Exit 0 whether or not anything changed; 2 for bad
JSON, a file that is not a doc, or an output that cannot be written.`;
