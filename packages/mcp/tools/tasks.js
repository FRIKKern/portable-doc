// SPDX-License-Identifier: Apache-2.0
// The tasks MCP tool. tools.js lists this file as the tool tasks, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tasks } from '../../cli/commands/tasks.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 93;
export const help = "list a doc's open checklist items with the heading above and the list's path";
export const flow = 'packages/cli/commands/tasks.js tasks ─► { items: [{ path, index, checked, text, under }] }';
export const readme = '| `tasks` | `doc`, optional `all` (default `false`) | `{ items: [{ path, index, checked, text, under }] }`, the rows `portable-doc tasks --json` prints for one doc, without its `file`: each open item of a checklist (a list with `task: true`), at any depth (in a section, a callout\'s body, a tab or a nested list), in document order, `path` the list\'s JSON pointer, `index` the item\'s place in it, `text` its words and `under` the nearest heading before it or `null`; `all: true` lists the done items too, `checked: true`; `get` at `path` gives the list\'s `id`, which `apply_ops` `check-item { id, item: index, checked }` takes for a list at the top or in a section, tab, step, column or expandable; a doc with no checklist gives `{ items: [] }`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List the checklist items of a PortableDoc (lists with task: true), at any depth: in a section, a callout body, a tab or a nested list, as portable-doc tasks --json does for one doc. ' +
    "Gives { items: [{ path, index, checked, text, under }] } in document order: path the list's JSON pointer, index the item's place in it (from 0), text its words, under the nearest heading before it or null. " +
    'Only open items unless all is true. To tick one, read the list with get at path for its id, then apply_ops check-item { id, item: index, checked: true } (for a list at the top or in a section, tab, step, column or expandable).',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, all: { type: 'boolean', description: 'List the done items too (default false)' } },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'all') && typeof args.all !== 'boolean') throw bad('all must be true or false');
  const rows = tasks(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  return result({ items: args.all === true ? rows : rows.filter((r) => !r.checked) }, false, 'tasks');
}
