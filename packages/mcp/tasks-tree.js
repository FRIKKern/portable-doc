// SPDX-License-Identifier: Apache-2.0
// The tasks and tree tools: a doc's checklist items and its every block with its path, as portable-doc tasks --json and tree --json list them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { tasks } from '../cli/commands/tasks.js';
import { tree } from '../cli/commands/tree.js';
import { branchAt } from '../cli/tree-at.js';
import { eachBlock } from '../cli/block-walk.js';
import { clip } from './section.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

export const tasksTool = (DOC, annotations) => ({
  name: 'tasks',
  annotations,
  description:
    'List the checklist items of a PortableDoc (each item of a list with task: true, at any depth: in a section, a callout body, a tab or a nested list), open ones only unless all: true, as portable-doc tasks --json lists them for one doc. ' +
    'Gives { items: [{ path, index, checked, text, under, id }] } in document order: path the list\'s JSON pointer, index the item\'s place in it (from 0), checked true for a done item, text its words, under the text of the nearest heading before it or null, ' +
    "and id the list's id or null. check-item { id, item: index, checked } in apply_ops ticks it in a list it finds by id (top level, or in a section, tab, column, step or expandable; not in a callout body or a nested list); a list with no id gets one from the ids tool first. A doc with no checklist gives { items: [] }.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      all: { type: 'boolean', default: false, description: 'true lists the done items too, as portable-doc tasks --all' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The tasks reply for a checked doc: the rows of tasks(), open ones unless args.all, each with its list's id. */
export function tasksReply(args) {
  if (Object.hasOwn(args, 'all') && typeof args.all !== 'boolean') throw bad('all must be true or false');
  const blocks = blocksOf(args.doc);
  // The same walk tasks() takes, so each row's path finds its list.
  const ids = new Map();
  eachBlock(blocks, (b, path) => {
    if (b.task === true && typeof b.id === 'string' && b.id !== '') ids.set(path, b.id);
  });
  const items = tasks(blocks).filter((r) => args.all === true || !r.checked);
  return { items: items.map((r) => ({ ...r, id: ids.get(r.path) ?? null })) };
}

export const treeTool = (DOC, annotations) => ({
  name: 'tree',
  annotations,
  description:
    'List every block of a PortableDoc, nested ones too (in a section, a callout body, a tab, a list item), in document order, as portable-doc tree --json lists them, so the doc\'s shape is mapped in one call. ' +
    'Gives { blocks: [{ type, id, path, depth, text }] }: path the block\'s JSON pointer, id its id or null, depth 1 for a top block, text the first 40 characters of its plain text. ' +
    'at, a JSON pointer, a block id or a heading\'s #anchor as get finds it, gives only the branch holding that block, as tree --at: each ancestor (ancestor: true), then the block and what it holds (ancestor: false); one that finds no block is InvalidParams naming the nearest. ' +
    'depth lists blocks down to that nesting level (1: top blocks only; with at, 1: the block alone), as tree --depth.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      at: { type: 'string', minLength: 1, description: 'a JSON pointer such as /blocks/2, a block id, or a heading anchor such as #setup, as get takes it' },
      depth: { type: 'integer', minimum: 1, description: 'list blocks down to this nesting level, as portable-doc tree --depth' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The tree reply for a checked doc: { blocks }, the rows tree --json prints for the same --at and --depth. */
export function treeReply(args) {
  const { at, depth } = args;
  if (at !== undefined && (typeof at !== 'string' || at === '')) throw bad('at must be a JSON pointer such as /blocks/2, a block id or a heading anchor such as #setup');
  if (depth !== undefined && !(Number.isSafeInteger(depth) && depth >= 1)) throw bad('depth must be a whole number from 1');
  const blocks = blocksOf(args.doc);
  const max = depth ?? Infinity;
  if (at === undefined) return { blocks: tree(blocks, max) };
  const branch = branchAt(blocks, at, max);
  if (branch.missing) throw bad(`${branch.what} ${JSON.stringify(clip(at))}${branch.nearest === undefined ? '' : `; the nearest is ${JSON.stringify(clip(branch.nearest))}`}`);
  return { blocks: branch.rows };
}
