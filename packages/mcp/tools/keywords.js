// SPDX-License-Identifier: Apache-2.0
// The keywords MCP tool. tools.js lists this file as the tool keywords, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { keywordRows } from '../../cli/commands/keywords.js';
import { MAX_DOCS } from '../../cli/index-file.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 455;
export const help = "list each doc's most distinctive words and two-word phrases, scored by TF-IDF over the docs sent";
export const flow = 'packages/cli/commands/keywords.js keywordRows ─► { keywords: [{ doc, keywords: [{ term, score }] }] }';
export const readme = `| \`keywords\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative path such as \`guide/setup.json\`), optional \`top\` (1 to 30, default 8) | \`{ keywords: [{ doc, keywords: [{ term, score }] }] }\`, the list \`portable-doc keywords --json\` prints for a folder holding those docs under those names, in name order: for each doc its \`top\` words and two-word phrases by TF-IDF over the search index's folded, heading-weighted words, numbers, ids and code words left out, scores rounded to two places; nothing is written; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    "List each doc's most distinctive terms, as portable-doc keywords --json does for a folder holding the docs under their names, for search pages, feeds and tag ideas. " +
    'Each word and two-word phrase is scored by TF-IDF over the docs sent: its count as search indexes it (folded words, a heading word counted three times, common words left out) times the log of the number of docs over the docs that hold it, so a term in every doc scores nothing. ' +
    'Numbers, ids and words a doc writes in code are left out; a plural merges into its singular. Gives { keywords: [{ doc, keywords: [{ term, score }] }] }: the docs in name order, each with its top terms (default 8), scores rounded to two places. Nothing is read, written or fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs to score: each its relative path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as guide/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      top: { type: 'integer', minimum: 1, maximum: 30, default: 8, description: 'How many terms to give for each doc' },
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
  const top = args.top ?? 8;
  if (!Number.isSafeInteger(top) || top < 1 || top > 30) throw bad(`top must be a whole number from 1 to 30, not ${String(JSON.stringify(top)).slice(0, 80)}`);
  // In name order, as the folder walk sorts the files it finds.
  const sorted = [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return result({ keywords: keywordRows(sorted.map((d) => ({ file: d.name, doc: d.doc })), { top }) }, false, 'keywords');
}
