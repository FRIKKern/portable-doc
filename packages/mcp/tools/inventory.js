// SPDX-License-Identifier: Apache-2.0
// The inventory MCP tool: the spreadsheet portable-doc inventory writes, one row per doc, for the docs
// sent, from the same inventoryRows, without the git columns. tools.js lists this file as the tool
// inventory, at its order; the bin's --help and the README's tool table are built from help, flow and
// readme. See tools.js.

import { RUN } from '../../cli/commands/check.js';
import { COLUMNS as ALL_COLUMNS, inventoryRows } from '../../cli/commands/inventory.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { DOC, LOCAL, argumentText, bad, checkDoc, isMap, result } from '../tool-kit.js';
import { deadLinks } from './report.js';

export const MAX_INVENTORY_DOCS = 200;
// Every column of the command but last_change and last_author: there is no git over MCP.
export const COLUMNS = ALL_COLUMNS.filter((c) => c !== 'last_change' && c !== 'last_author');
const listed = COLUMNS.join(', ');

export const order = 385;
export const help = 'one spreadsheet row per doc sent: words, sections, links in and out, owner, tags, kind and problems, as portable-doc inventory writes it';
export const flow = 'packages/cli/commands/inventory.js inventoryRows (no git) + report.js deadLinks ─► { rows }';
export const readme =
  `| \`inventory\` | \`docs\` (1 to ${MAX_INVENTORY_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`), optional \`columns\` (some of ${COLUMNS.map((c) => `\`${c}\``).join(', ')}, in the order wanted) | ` +
  '`{ rows: [{ path, title, words, minutes, sections, images, links_out, links_in, owner, tags, kind, problems, summary }] }`, the rows `portable-doc inventory --format json --no-config` writes for the same docs written as files named `name`, `path` the `name`, from the same function, without `last_change` and `last_author` (no git here); ' +
  '`problems` counts what `check` lists, a dead link being a `#name` the doc lacks or a relative address to no doc sent or to a `#name` that doc lacks, and no image file is measured; `columns` keeps just those keys, in its order; ' +
  'nothing is fetched; a name that is not a relative `.json` path, a name used twice, a `doc` that is not a doc or an unknown column is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `List 1 to ${MAX_INVENTORY_DOCS} PortableDocs as a spreadsheet, one row per doc, as portable-doc inventory --format json --no-config does for the same docs written as files named name (a relative .json path such as guide/setup.json). ` +
    'Gives { rows: [{ path, title, words, minutes, sections, images, links_out, links_in, owner, tags, kind, problems, summary }] }, path the name: words, minutes and images as the stats tool counts them, sections the headed sections, ' +
    'links_out the addresses in the doc, links_in the links to it from the other docs sent, owner meta.owner, tags meta.tags and tag nodes, kind meta.kind, problems how many problems check lists (a dead link being a #name the doc lacks or a relative address to no doc sent), summary meta.summary or its first 20 words. ' +
    'last_change and last_author are left out: there is no git here. Nothing is fetched and no image file is measured. ' +
    `columns keeps just those keys, in its order: ${listed}. A name that is not a relative .json path, a name used twice or an unknown column is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_INVENTORY_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; links resolve against it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to list, in order',
      },
      columns: { type: 'array', minItems: 1, items: { type: 'string', enum: COLUMNS }, description: `Just these columns, in this order: ${listed}` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs, columns = COLUMNS } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_INVENTORY_DOCS) throw bad(`docs must be an array of 1 to ${MAX_INVENTORY_DOCS} { name, doc } entries`);
  if (!Array.isArray(columns) || columns.length < 1) throw bad(`columns must be a list of column names: ${listed}`);
  const unknown = columns.find((c) => !COLUMNS.includes(c));
  if (unknown !== undefined) throw bad(`columns: no column ${shown(argumentText(unknown))}; the columns: ${listed}`);
  const byName = new Map();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? shown(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (byName.has(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    byName.set(entry.name, entry.doc);
  });
  // check's checks, the links looked up among the docs sent rather than on disk, and no image file measured.
  const cache = new Map();
  const run = { ...RUN, links: (name, doc) => deadLinks(name, doc, byName, cache), 'image-size': () => [], master: () => [] };
  const rows = inventoryRows(docs.map(({ name, doc }) => ({ file: name, name, doc })), null, { git: false, run });
  return result({ rows: rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]]))) }, false, 'inventory');
}
