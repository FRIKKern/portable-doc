// SPDX-License-Identifier: Apache-2.0
// The tasks MCP tool. tools.js lists this file as the tool tasks, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tasks } from '../../cli/commands/tasks.js';
import { MAX_TASKS_DOCS, tasksSets } from '../tasks-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 320;
export const help = 'list the open checklist items with the heading above and the list path';
export const flow = 'packages/cli/commands/tasks.js tasks ─► { items: [{ path, index, checked, text, under }] }';
export const readme = '| `tasks` | `doc`, or `docs` (1 to 200 `{ name, doc }`, names relative file names such as `notes/monday.json`), optional `all` (default `false`) | `{ items: [{ path, index, checked, text, under }] }`, the rows `portable-doc tasks --json` prints for one doc, without `file`: each item of a checklist (a list with `task: true`), at any depth (a section, a callout\'s body, a tab, a nested list), in document order, the open ones unless `all: true`; `path` the list\'s JSON pointer, `index` the item\'s place in it (the `item` of `check-item`, whose `id` is the list\'s id, read with `get` at `path`), `text` its words and `under` the nearest heading before it or `null`; a doc with no checklist gives `{ items: [] }`; `docs` gives the items across the set, each row with its doc\'s `name`, the docs sorted by name, the rows `tasks <folder> --json` prints for a folder holding those docs under those names, with `name` for `file`; `doc` and `docs` together, or a `doc` that is not a doc, is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List the checklist items of a PortableDoc (lists with task: true, at any depth: a section, a callout\'s body, a tab, a nested list), as portable-doc tasks --json does for one doc, so what is left to do is found without walking the JSON. ' +
    'Gives { items: [{ path, index, checked, text, under }] } in document order, the open items only unless all is true: path the list\'s JSON pointer such as /blocks/3/items/0/children/0, index the item\'s place in that list counting from 0, checked true for a done item, text the item\'s words and under the text of the nearest heading before it, or null. ' +
    'An item whose words start or end with @name (letters, digits, - and _) also has owner, the name without @; one with due:YYYY-MM-DD, due:today or due:tomorrow also has due, the date as YYYY-MM-DD (today counted in UTC); an item naming neither has neither key. ' +
    'To tick one, apply_ops check-item { id, item, checked } takes the list\'s id (get at path gives the list) and index as item. A doc with no checklist gives { items: [] }. ' +
    `Send docs, 1 to ${MAX_TASKS_DOCS} { name, doc } entries named by relative file names such as notes/monday.json, instead of doc to see what is open across a set of notes in one call: each row also has name, the doc's name, the docs sorted by name, as portable-doc tasks <folder> --json lists a folder holding those docs under those names (name for file); all applies to each doc. doc and docs together is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TASKS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as notes/monday.json; each of its rows carries it as name" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to list the items of together, as tasks <folder> does',
      },
      all: { type: 'boolean', default: false, description: 'true lists the done items too, as portable-doc tasks --all' },
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('tasks needs doc, or docs');
  if (one) checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'all') && typeof args.all !== 'boolean') throw bad('all must be true or false');
  if (many) return result(tasksSets(args.docs, size, { all: args.all === true }), false, 'tasks');
  const found = tasks(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  return result({ items: args.all ? found : found.filter((r) => !r.checked) }, false, 'tasks');
}
