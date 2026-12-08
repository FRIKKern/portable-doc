// SPDX-License-Identifier: Apache-2.0
// The cards MCP tool: the landing cards block portable-doc cards writes, for docs sent rather than a folder,
// from the command's own docCard, folderCard and sortedItems. tools.js lists this file as the tool cards,
// at its order; the bin's --help and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { SORTS, docCard, folderCard, sortedItems } from '../../cli/commands/cards.js';
import { titleOf } from '../../cli/commands/feed.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { shown } from '../../cli/words.js';
import { isName } from '../graph.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 322;
export const help = 'give the landing cards block portable-doc cards writes for the docs sent: one card per doc and subfolder';
export const flow = 'packages/cli/commands/cards.js docCard + folderCard + sortedItems ─► { block }';
export const readme =
  `| \`cards\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative \`.json\` path in the landing doc's folder), optional \`depth\` (1 to 10, default 1) and \`sort\` (\`order\`, the default, or \`title\`) | ` +
  '`{ block }`: the `cards` block, marked `meta.generated`, that `portable-doc cards` writes into `index.json` of a folder holding the docs sent under their names: a card per doc with its title, `meta.summary` or first 25 words, `meta.image` and a `./` link; a subfolder at the last level gets one card (its `index.json`, else its name); drafts and `index.json` itself are left out; ' +
  'nothing is read, written or fetched; a bad entry or a name used twice is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Give the landing cards block portable-doc cards writes into index.json of a folder holding the docs sent under their names, so an agent building a landing page inserts it rather than assembling cards by hand. ' +
    'Each doc gets a card: its title (else its first heading, else its file name), its meta.summary or else its first 25 words, its meta.image when set (moved to read from the landing doc), and a link relative to the landing doc (./guide.json). ' +
    'depth N lists docs N folders down (1 by default); a folder at the last level gets one card, from its index.json when sent, else titled with its name and linking to ./folder/. A draft (meta.draft true) and index.json itself (the landing doc) are left out. ' +
    'sort order (the default) follows meta.order, then the link; sort title orders by title. Gives { block }: { type: "cards", meta: { generated: true }, items }, ready to insert. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: "The docs: each its relative path in the landing doc's folder and its doc",
        items: { type: 'object', properties: { name: { type: 'string', minLength: 1, description: 'The relative path, such as guide/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      depth: { type: 'integer', minimum: 1, maximum: 10, default: 1, description: 'List docs this many folders down; a folder at the last level gets one card' },
      sort: { type: 'string', enum: Object.keys(SORTS), default: 'order', description: 'order (meta.order, then the link) or title' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

// The folder the names sit in, never read: links and image paths are made relative to it.
const ROOT = path.resolve('/landing');
const at = (name) => path.join(ROOT, name);
// What portable-doc cards does not read in a folder: dot entries, node_modules, the config file.
const unread = (parts) => parts.some((p) => p.startsWith('.')) || parts.slice(0, -1).includes('node_modules') || !parts.at(-1).endsWith('.json') || parts.at(-1) === 'portable-doc.json';

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  const { depth = 1, sort = 'order' } = args;
  if (!Number.isSafeInteger(depth) || depth < 1 || depth > 10) throw bad(`depth must be a whole number from 1 to 10, not ${String(JSON.stringify(depth)).slice(0, 80)}`);
  if (typeof sort !== 'string' || !Object.hasOwn(SORTS, sort)) throw bad(`sort takes title or order, not ${String(JSON.stringify(sort)).slice(0, 80)}`);
  const byName = new Map();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${shown(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? shown(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (byName.has(entry.name)) throw bad(`docs[${i}].name ${shown(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    byName.set(entry.name, entry.doc);
  });
  // As cards walks a folder: docs above the last level are cards; each folder at it is one card.
  const cards = [];
  const folders = new Map();
  for (const [name, doc] of byName) {
    const parts = name.split('/');
    if (name === 'index.json' || unread(parts)) continue;
    if (parts.length - 1 < depth) cards.push(docCard(doc, at(name), ROOT, titleOf(doc, at(name))));
    else {
      const folder = parts.slice(0, depth).join('/');
      if (!folders.has(folder)) folders.set(folder, false);
      if (parts.length - 1 === depth) folders.set(folder, true);
    }
  }
  for (const [folder, holdsDocs] of folders) {
    const index = byName.get(`${folder}/index.json`);
    if (index !== undefined) cards.push(docCard(index, at(`${folder}/index.json`), ROOT, titleOf(index, at(folder))));
    else if (holdsDocs) cards.push(folderCard(at(folder), ROOT));
  }
  return result({ block: { type: 'cards', meta: { generated: true }, items: sortedItems(cards, sort) } }, false, 'cards');
}
