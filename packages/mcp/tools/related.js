// SPDX-License-Identifier: Apache-2.0
// The related MCP tool. tools.js lists this file as the tool related, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { LINK_BONUS, TAG_BONUS, relatedRows } from '../../cli/commands/related.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 450;
export const help = 'name the docs most like each doc sent, by shared words, tags and links';
export const flow = 'packages/cli/commands/related.js relatedRows ─► { related: [{ doc, related: [{ doc, score }] }] }';
export const readme = `| \`related\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative path such as \`guide/setup.json\`), optional \`top\` (1 to 10, default 3) | \`{ related: [{ doc, related: [{ doc, score }] }] }\`, the list \`portable-doc related --json\` prints for a folder holding those docs under those names, in name order: for each doc its \`top\` best matches, the cosine of the search index's word weights plus ${TAG_BONUS} for each shared tag and ${LINK_BONUS} when either links to the other, rounded to two places; nothing is written; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Name the docs most like each doc sent, as portable-doc related --json does for a folder holding them under their names, so a reader finds what else to read. ' +
    `Every pair is scored by the cosine of their word weights as search indexes them (folded words, a heading word counted three times, common words left out, each word weighted down by how many docs hold it), plus ${TAG_BONUS} for each tag both use and ${LINK_BONUS} when either links to the other; a Related section portable-doc related --write wrote is not counted. ` +
    'Gives { related: [{ doc, related: [{ doc, score }] }] }: the docs in name order, each with its top best matches (default 3), scores rounded to two places. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs to compare: each its relative path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as guide/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      top: { type: 'integer', minimum: 1, maximum: 10, default: 3, description: 'How many matches to give for each doc' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(String(s).slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const top = args.top ?? 3;
  if (!Number.isSafeInteger(top) || top < 1 || top > 10) throw bad(`top must be a whole number from 1 to 10, not ${String(JSON.stringify(top)).slice(0, 80)}`);
  // In name order, as the folder walk sorts the files it finds.
  const sorted = [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return result({ related: relatedRows(sorted.map((d) => ({ file: d.name, doc: d.doc })), { top }) }, false, 'related');
}
