// SPDX-License-Identifier: Apache-2.0
// The tasks MCP tool. tools.js lists this file as the tool tasks, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tasks } from '../../cli/commands/tasks.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 95;
export const help = 'list the open checklist items with the heading above and the list path';
export const flow = 'packages/cli/commands/tasks.js tasks ─► { items: [{ path, index, checked, text, under, id }] }';
export const readme = '| `tasks` | `doc`, optional `all` (default `false`) | `{ items: [{ path, index, checked, text, under, id }] }`, the rows `portable-doc tasks --json` prints for one doc, without `file`, plus `id`: each open item of a checklist (a list with `task: true`) at any depth, in a section, a callout\'s body, a tab or a nested list, in document order; `path` the list\'s JSON pointer, `index` the item\'s place in it, `text` its words, `under` the nearest heading\'s text before it or `null`, and `id` the list\'s block id or `null`, so `apply_ops` `check-item { id, item: index, checked }` ticks an item whose list has an id; `all: true` lists done items too; a doc with no checklist gives `{ items: [] }`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List the open checklist items of a PortableDoc (items of a list with task: true), nested ones too (in a section, a callout\'s body, a tab or a nested list), as portable-doc tasks --json does for one doc, so an agent sees what is left without walking the JSON. ' +
    'Gives { items: [{ path, index, checked, text, under, id }] } in document order: path the list\'s JSON pointer, index the item\'s place in it, text its words, under the text of the nearest heading before it or null, id the list\'s block id or null. ' +
    'Tick an item whose list has an id with apply_ops check-item { id, item: index, checked: true }. all: true lists the done items too. A doc with no checklist gives { items: [] }.',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, all: { type: 'boolean', description: 'List the done items too (default false)' } },
    required: ['doc'],
    additionalProperties: false,
  },
};

// The value at JSON pointer `path` in `doc`, or undefined.
const unescape = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');
const at = (doc, path) => path.split('/').slice(1).map(unescape).reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), doc);
const listId = (list) => (isMap(list) && typeof list.id === 'string' && list.id !== '' ? list.id : null);

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'all') && typeof args.all !== 'boolean') throw bad('all must be true or false');
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = tasks(blocks).filter((r) => args.all === true || !r.checked);
  return result({ items: rows.map((r) => ({ ...r, id: listId(at({ blocks }, r.path)) })) }, false, 'tasks');
}
