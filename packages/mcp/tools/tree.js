// SPDX-License-Identifier: Apache-2.0
// The tree MCP tool. tools.js lists this file as the tool tree, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tree } from '../../cli/commands/tree.js';
import { branchAt } from '../../cli/tree-at.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 96;
export const help = 'list every block, nested ones too, with its path, type, id and depth';
export const flow = 'packages/cli/commands/tree.js tree, packages/cli/tree-at.js branchAt ─► { blocks: [{ type, id, path, depth, text }] }';
export const readme = '| `tree` | `doc`, optional `at` (a block\'s JSON pointer, id or `#anchor`, as `get` takes it), optional `depth` (a whole number from 1) | `{ blocks: [{ type, id, path, depth, text }] }`, the list `portable-doc tree --json` prints: every block, nested ones too (in a section, a callout\'s body, a tab, a list item), in document order, `path` its JSON pointer, `id` its block id or `null`, `depth` 1 for a top block and `text` the first 40 characters of its plain text, so an agent maps a doc\'s shape in one call; `depth` lists blocks down to that nesting level; `at` gives only the branch holding that block, its ancestors (`ancestor: true`) then it and what it holds (`ancestor: false`), `depth` then counting from it; an `at` that names no block is `InvalidParams` naming the nearest; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every block of a PortableDoc, nested ones too, as portable-doc tree --json does, so the shape of a doc is read in one call. ' +
    'Gives { blocks: [{ type, id, path, depth, text }] } in document order: path the JSON pointer get and apply_ops take, id the block id or null, depth 1 for a top block, text the start of its plain text. ' +
    'depth lists blocks down to that nesting level. at (a JSON pointer, block id or #anchor, as get takes it) gives only the branch holding that block: its ancestors (ancestor: true), then it and what it holds (ancestor: false), depth counting from it.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      at: { type: 'string', minLength: 1, description: 'A JSON pointer such as /blocks/3, a block id, or a heading anchor such as #install' },
      depth: { type: 'integer', minimum: 1, description: 'List blocks down to this nesting level (1: top blocks only; with at, 1: the block alone)' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const { at, depth } = args;
  if (at !== undefined && (typeof at !== 'string' || at === '')) throw bad('at must be a JSON pointer such as /blocks/3, a block id or a heading anchor');
  if (depth !== undefined && !(Number.isInteger(depth) && depth >= 1)) throw bad('depth must be a whole number from 1');
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const max = depth ?? Infinity;
  if (at === undefined) return result({ blocks: tree(blocks, max) }, false, 'tree');
  const branch = branchAt(blocks, at, max);
  if (branch.missing) throw bad(`${branch.what} ${JSON.stringify(clip(branch.missing))}${branch.nearest === undefined ? '' : `; the nearest is ${JSON.stringify(clip(branch.nearest))}`}`);
  return result({ blocks: branch.rows }, false, 'tree');
}
