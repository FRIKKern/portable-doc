// SPDX-License-Identifier: Apache-2.0
// The cards MCP tool. tools.js lists this file as the tool cards, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { SORTS, cardsOf } from '../../cli/commands/cards.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_CARDS_DOCS = 1000;

export const order = 327;
export const help = 'give the landing cards block portable-doc cards writes for the docs sent: one card per doc and subfolder';
export const flow = 'packages/cli/commands/cards.js cardsOf ─► { block }';
export const readme = `| \`cards\` | \`docs\` (1 to ${MAX_CARDS_DOCS} \`{ name, doc }\`, \`name\` the relative \`.json\` path the doc would have in the folder), optional \`depth\` (1 to 10, default 1) and \`sort\` (\`order\`, the default, or \`title\`) | \`{ block }\`: the \`cards\` block, marked \`meta.generated\`, that \`portable-doc cards\` writes into \`index.json\` for the same docs written as files under those names: one card per doc and per subfolder \`depth\` levels down with its title, \`meta.summary\` or first 25 words, \`meta.image\` and a link relative to the landing doc; drafts and a doc named \`index.json\` (the landing doc) are left out; a duplicate \`name\` or one that is not a relative \`.json\` path is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Give the landing cards block portable-doc cards writes into index.json for a folder holding these docs under their names, ready to insert into a landing doc. ' +
    `docs is 1 to ${MAX_CARDS_DOCS} { name, doc }, name the relative .json path the doc has in that folder (guides/setup.json). ` +
    'Each doc depth folders down or less gets a card: its title (else its first heading, else its file name), meta.summary or else its first 25 words, meta.image when set, and a link relative to the landing doc (./guides/setup.json). ' +
    'A folder at the last level gets one card: its index.json doc\'s, else one titled with the folder\'s name linking to the folder, when docs sit directly in it. ' +
    'A draft (meta.draft true) is left out, as is a doc named index.json, the landing doc itself. sort order (the default) orders the cards by meta.order then link; title by title. ' +
    'Gives { block }: a cards block with meta.generated true, so portable-doc cards refreshes it later. A duplicate name or a name that is not a relative .json path is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_CARDS_DOCS,
        description: 'The docs: each its relative .json path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative .json path, such as guides/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      depth: { type: 'integer', minimum: 1, maximum: 10, default: 1, description: 'List docs this many folders down; folders at the last level get one card each' },
      sort: { type: 'string', enum: ['order', 'title'], default: 'order', description: 'order: by meta.order, then link; title: by title' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(String(v).slice(0, 200));
// The landing doc's folder: deep enough that an image path climbing out of it keeps every ../ the command writes.
const ROOT = path.resolve(path.sep, Array(16).fill('up').join(path.sep), 'landing');
const at = (rel) => path.join(ROOT, rel);

/** Why `name` is not a path portable-doc cards would read as a doc under a folder, or null. */
function nameProblem(name) {
  if (typeof name !== 'string' || !name.endsWith('.json')) return 'is not a .json path';
  const parts = name.split('/');
  if (name.includes('\\') || name.includes('\0') || parts.some((p) => p === '' || p === '.' || p === '..')) return 'is not a relative path such as guides/setup.json';
  if (parts.some((p) => p.startsWith('.') || p === 'node_modules')) return 'is a hidden file or under a folder portable-doc cards does not read';
  if (parts.at(-1) === 'portable-doc.json') return 'is the config file portable-doc cards does not read as a doc';
  return null;
}

export async function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_CARDS_DOCS) throw bad(`docs must hold 1 to ${MAX_CARDS_DOCS} { name, doc } entries`);
  const depth = args.depth ?? 1;
  if (!(Number.isInteger(depth) && depth >= 1 && depth <= 10)) throw bad(`depth must be a whole number from 1 to 10, not ${quoted(depth)}`);
  const sort = args.sort ?? 'order';
  if (typeof sort !== 'string' || !Object.hasOwn(SORTS, sort)) throw bad(`sort is order or title, not ${quoted(sort)}`);

  const seen = new Set();
  const found = [];
  // Each folder at the last level, as portable-doc cards walks it: its index.json doc, and whether docs sit directly in it.
  const folders = new Map();
  args.docs.forEach((item, i) => {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    const why = nameProblem(item.name);
    if (why) throw bad(`docs[${i}].name ${quoted(item.name)} ${why}`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    const parts = item.name.split('/');
    if (parts.length - 1 < depth) {
      if (item.name !== 'index.json') found.push({ doc: item.doc, file: at(item.name) });
      return;
    }
    const key = parts.slice(0, depth).join('/');
    const folder = folders.get(key) ?? { index: null, direct: false };
    folders.set(key, folder);
    if (parts.length - 1 === depth) folder.direct = true;
    if (parts.length - 1 === depth && parts.at(-1) === 'index.json') folder.index = item.doc;
  });
  for (const [key, folder] of folders) {
    if (folder.index) found.push({ doc: folder.index, file: at(`${key}/index.json`), name: at(key) });
    else if (folder.direct) found.push({ folder: at(key) });
  }
  return result({ block: { type: 'cards', meta: { generated: true }, items: cardsOf(found, ROOT, sort) } }, false, 'cards');
}
