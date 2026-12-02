// SPDX-License-Identifier: Apache-2.0
// The terms MCP tool. tools.js lists this file as the tool terms, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { suggest } from '../../cli/commands/terms.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TERMS_DOCS = 200;
export const MAX_GROUPS = 500;
export const MIN_USES = 2;

export const order = 305;
export const help = 'group the spellings that disagree across docs, such as e-mail and email, with counts and first places';
export const flow = 'packages/cli/commands/terms.js suggest ─► { groups: [{ winner, spellings: [{ spelling, count, first }] }], more? }';
export const readme = `| \`terms\` | \`docs\` (1 to ${MAX_TERMS_DOCS} entries \`{ name, doc }\`, \`name\` any label such as a file name, each used once), optional \`min\` (a whole number from 2, default ${MIN_USES}) | \`{ groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }\`, the groups \`portable-doc terms --suggest --json\` lists for the same docs: words that differ only by case, a hyphen or a space (\`email\` and \`e-mail\`, \`Github\` and \`GitHub\`, \`login\` and \`log in\`), each group with two spellings or more, most used group first; \`winner\` the most used spelling, \`spellings\` most used first, \`first\` the doc and the JSON pointer of the block where the spelling is first seen; code, maths, terminal blocks and addresses are left out, and a capital at a sentence start counts as the small-letter spelling; \`min\` drops groups with fewer uses in all; at most ${MAX_GROUPS} groups, with \`more\` counting the rest; fewer than 1 or more than ${MAX_TERMS_DOCS} docs, an entry that is not \`{ name, doc }\`, a name used twice or a \`min\` that is not a whole number from 2 is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Group the spellings that disagree across 1 to ${MAX_TERMS_DOCS} PortableDocs, as portable-doc terms --suggest --json does, so an agent sees which variants are used where before it fixes the docs to one spelling with replace. ` +
    'Words that differ only by case, a hyphen or a space meet in one group: email and e-mail, Github and GitHub, login and log in. ' +
    'Gives { groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }, most used group first, each with two spellings or more: winner the most used spelling, spellings most used first, first the doc name and the JSON pointer of the block where that spelling is first seen. ' +
    'Code, maths, terminal blocks and addresses are left out; a capital at a sentence start is not a spelling of its own. ' +
    `min (default ${MIN_USES}) drops groups with fewer uses in all. At most ${MAX_GROUPS} groups; when there were more, more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TERMS_DOCS,
        description: 'The docs to read, each { name, doc }',
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'A label for the doc, such as its file name; first places name it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
      },
      min: { type: 'integer', minimum: 2, default: MIN_USES, description: 'the least uses a group needs, all its spellings together, to be listed' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TERMS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TERMS_DOCS} { name, doc } entries`);
  if (Object.hasOwn(args, 'min') && !(Number.isSafeInteger(args.min) && args.min >= 2)) throw bad(`min must be a whole number from 2, not ${JSON.stringify(args.min)}`);
  const min = args.min ?? MIN_USES;
  const names = new Set();
  const read = docs.map((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    return { file: entry.name, blocks: Array.isArray(entry.doc) ? entry.doc : entry.doc.blocks };
  });
  const all = suggest(read).filter((g) => g.uses >= min);
  const groups = all.slice(0, MAX_GROUPS).map((g) => ({
    winner: g.spellings[0].word,
    spellings: g.spellings.map((s) => ({ spelling: s.word, count: s.count, first: { name: s.file, path: s.path } })),
  }));
  return result(all.length > MAX_GROUPS ? { groups, more: all.length - MAX_GROUPS } : { groups }, false, 'terms');
}
