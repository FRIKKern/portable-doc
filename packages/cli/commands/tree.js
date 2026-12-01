// SPDX-License-Identifier: Apache-2.0
// `portable-doc tree`: every block, nested ones too, indented by nesting, each with its block path.

import { toPlainText } from '@portable-doc/text';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { clip, shown } from '../words.js';
import { eachBlock } from './outline.js';

export const order = 7.2;
export const synopsis = '[file]';
export const summary = 'list every block, nested ones too, with its block path';
export const usage = `Usage: portable-doc tree [file] [--depth N] [--json]

Every block, nested ones too, indented by nesting: type, id when set, block path
and the start of its text.
  --depth N   list blocks down to nesting level N (1: top blocks only)
  --json      print the blocks as a JSON list
Exit: 0 listed (an empty doc says so), 2 usage error, unreadable file or bad JSON.`;

const flags = { '--depth': 'depth=', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const TEXT = 40;

/** Every block under `blocks` down to nesting level `max`, in document order: { type, id, path, depth, text }, depth 1 for a top block. */
export function tree(blocks, max = Infinity) {
  const out = [];
  eachBlock(blocks, (b, path, depth) => {
    if (depth + 1 > max) return;
    const text = toPlainText([b]).replace(/\s+/g, ' ').trim();
    out.push({ type: b.type, id: typeof b.id === 'string' && b.id !== '' ? b.id : null, path, depth: depth + 1, text: clip(text, TEXT) });
  });
  return out;
}

const line = (r) => `${'  '.repeat(r.depth - 1)}${shown(r.type)}  ${shown(r.path)}${r.id === null ? '' : `  id ${shown(r.id)}`}${r.text === '' ? '' : `  ${shown(r.text)}`}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('tree takes one file');
  if (opts.depth !== undefined && !/^[1-9][0-9]*$/.test(opts.depth)) throw new UsageError(`--depth takes a whole number from 1, not ${shown(opts.depth)}`);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  const rows = tree(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [], opts.depth === undefined ? Infinity : Number(opts.depth));
  if (opts.json) return io.stdout(jsonText(rows)), 0;
  io.stdout(rows.length ? rows.map(line).join('') : `${input.name}: no blocks\n`);
  return 0;
}

export const readme = `## Tree

\`\`\`console
$ npx portable-doc tree guide.json
heading  /blocks/0  id guide  Guide
section  /blocks/1  Install Info: Run the installer.
  heading  /blocks/1/blocks/0  Install
  callout  /blocks/1/blocks/1  Info: Run the installer.
    paragraph  /blocks/1/blocks/1/slots/body/0  Run the installer.
\`\`\`

Every block, nested ones too (in a section, a callout's body, a tab), in
document order, indented by nesting: its type, its block path, its id when set
and the first 40 characters of its plain text. When a \`validate\` path such as
\`/blocks/3/body/2/items/0\` is hard to picture, the tree shows where it is.
\`--depth N\` lists blocks down to nesting level N; \`--depth 1\` lists only the
top blocks. \`--json\` prints the same as a list of
\`{ type, id, path, depth, text }\`, depth 1 for a top block. An empty doc prints
\`<file>: no blocks\` and exits 0; bad JSON exits 2.`;
