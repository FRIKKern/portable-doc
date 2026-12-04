// SPDX-License-Identifier: Apache-2.0
// The tree MCP tool. tools.js lists this file as the tool tree, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tree } from '../../cli/commands/tree.js';
import { branchAt } from '../../cli/tree-at.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 330;
export const help = 'list every block, nested ones too, with its type, id and block path';
export const flow = 'packages/cli/commands/tree.js tree, tree-at.js branchAt for at ─► { blocks: [{ type, id, path, depth, text }] }';
export const readme = '| `tree` | `doc`, optional `at` (a block\'s JSON pointer, else a block id, else a heading\'s anchor such as `#install`, as `get` finds it), optional `depth` (a whole number from 1) | `{ blocks: [{ type, id, path, depth, text }] }`, the list `portable-doc tree --json` prints: every block, nested ones too (a section, a callout\'s body, a tab, a list item), in document order, `path` its JSON pointer, `id` its block id or `null`, `depth` 1 for a top block and `text` the first 40 characters of its plain text, so an agent maps a doc\'s shape in one call; `depth` lists blocks down to that nesting level; `at` gives only the branch holding that block, as `--at`: each ancestor (`ancestor: true`), then the block and what it holds (`ancestor: false`), `depth` then counting from it; an `at` that names no block is `InvalidParams` naming the nearest; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every block of a PortableDoc, nested ones too (in a section, a callout\'s body, a tab, a list item), as portable-doc tree --json does, so an agent maps the doc\'s shape in one call. ' +
    'Gives { blocks: [{ type, id, path, depth, text }] } in document order: path the block\'s JSON pointer, id its block id or null, depth 1 for a top block, text the first 40 characters of its plain text. ' +
    'depth N lists blocks down to nesting level N. at, a JSON pointer, else a block id, else a heading anchor such as #install (as get finds it), gives only the branch holding that block: each ancestor with ancestor: true, then the block and what it holds with ancestor: false, depth then counting from that block. ' +
    'An at that names no block is InvalidParams naming the nearest path, id or anchor.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      at: { type: 'string', minLength: 1, description: 'one block, by JSON pointer, block id or #anchor: its ancestors, then it and what it holds, as portable-doc tree --at' },
      depth: { type: 'integer', minimum: 1, description: 'list blocks down to nesting level N (1: top blocks only; with at, 1: the block alone), as portable-doc tree --depth' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'at') && !(typeof args.at === 'string' && args.at !== '')) throw bad('at must be a JSON pointer, a block id or a #anchor');
  if (Object.hasOwn(args, 'depth') && !(Number.isSafeInteger(args.depth) && args.depth >= 1)) throw bad('depth must be a whole number from 1');
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const max = Object.hasOwn(args, 'depth') ? args.depth : Infinity;
  if (!Object.hasOwn(args, 'at')) return result({ blocks: tree(blocks, max) }, false, 'tree');
  const branch = branchAt(blocks, args.at, max);
  if (branch.missing !== undefined) throw bad(`${branch.what} ${JSON.stringify(clip(branch.missing))}${branch.nearest === undefined ? '' : `; the nearest is ${JSON.stringify(clip(branch.nearest))}`}`);
  return result({ blocks: branch.rows }, false, 'tree');
}
