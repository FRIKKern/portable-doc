// SPDX-License-Identifier: Apache-2.0
// `portable-doc tree`: every block, nested ones too, indented by nesting, each with its block path.

import { toPlainText } from '@portable-doc/text';
import { UsageError, jsonText, load, numberFlag, parseArgs } from '../shared.js';
import { clip, shown } from '../words.js';
import { branchAt } from '../tree-at.js';
import { eachBlock } from './outline.js';

export const order = 7.2;
export const synopsis = '[file]';
export const summary = 'list every block, nested ones too, with its block path';
export const usage = `Usage: portable-doc tree [file] [--at PATH|ID|#anchor] [--depth N] [--json]

Every block, nested ones too, indented by nesting: type, id when set, block path
and the start of its text.
  --at KEY    one block, by block path, id or #anchor as get finds it: its ancestors, then it
              and what it holds
  --depth N   list blocks down to nesting level N (1: top blocks only; with --at, 1: the block alone)
  --json      print the blocks as a JSON list
Exit: 0 listed (an empty doc says so), 2 usage error, unreadable file, bad JSON or no block for the --at key.`;

export const flags = { '--at': 'at=', '--depth': 'depth=', '--json': 'json' };

/** Each number flag's range, for numberFlag and number-flags.test.mjs. */
export const ranges = { '--depth': { min: 1 } };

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
  numberFlag(ranges, '--depth', opts.depth);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [];
  const max = numberFlag(ranges, '--depth', opts.depth) ?? Infinity;
  const branch = opts.at === undefined ? { rows: tree(blocks, max) } : branchAt(blocks, opts.at, max);
  if (branch.missing) return io.stderr(`${input.name}: ${branch.what} ${shown(branch.missing)}${branch.nearest === undefined ? '' : `; the nearest is ${shown(branch.nearest)}`}\n`), 2;
  const rows = branch.rows;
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
top blocks. \`--at PATH\`, \`--at ID\` or \`--at '#anchor'\` prints only the
branch holding one block, found as \`get\` finds it (a block path, else a block
id, else a heading's page anchor as \`render --heading-ids\` writes it): each of
its ancestors, then the block and what it holds, indented as above; \`--depth\`
then counts from that block. A path with no block exits 2 naming the deepest
block path on the way; an id or anchor with none exits 2 naming the nearest id
or anchor. \`--json\` prints the same as a list of
\`{ type, id, path, depth, text }\`, depth 1 for a top block, with
\`ancestor: true\` or \`false\` on each row under \`--at\`. An empty doc prints
\`<file>: no blocks\` and exits 0; bad JSON exits 2.`;
