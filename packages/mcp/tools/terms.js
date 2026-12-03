// SPDX-License-Identifier: Apache-2.0
// The terms MCP tool. tools.js lists this file as the tool terms, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { suggest } from '../../cli/commands/terms.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TERMS_DOCS = 200;
export const MAX_GROUPS = 500;

export const order = 305;
export const help = 'group spellings that disagree across docs, such as e-mail and email, with counts and first places';
export const flow = 'packages/cli/commands/terms.js suggest ─► { groups: [{ winner, spellings: [{ spelling, count, first }] }], more? }';
export const readme = `| \`terms\` | \`docs\` (1 to ${MAX_TERMS_DOCS} entries \`{ name, doc }\`), optional \`min\` (a whole number from 2, default 2) | \`{ groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }\`, the groups \`portable-doc terms --suggest --json\` lists for the same docs written as files named \`name\`: words that differ only by case, a hyphen or a space (\`email\` and \`e-mail\`, \`Github\` and \`GitHub\`, \`login\` and \`log in\`), each group with two spellings or more, most used spelling first and that one its \`winner\`, each spelling's count and the doc and JSON pointer of the block where it is first seen, so an agent fixes a set of docs to one spelling with \`replace\` or \`apply_ops\`; words are read as lint's terms rule reads them, code, maths, terminal blocks and addresses left out, and a capital at a sentence start is not a spelling of its own; \`min\` hides groups with fewer uses in all; most used groups first, at most ${MAX_GROUPS}, with \`more\` counting the rest; a name used twice, an entry that is not \`{ name, doc }\` or a \`min\` that is not a whole number from 2 is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Group the spellings that disagree across 1 to ${MAX_TERMS_DOCS} PortableDocs, as portable-doc terms --suggest --json does: words that differ only by case, a hyphen or a space, such as email and e-mail, Github and GitHub, login and log in. ` +
    'Gives { groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }: each group with two spellings or more, the most used spelling first and named winner, first the doc name and JSON pointer of the block where the spelling is first seen. ' +
    'Code, maths, terminal blocks and addresses are left out, and a capital at a sentence start is not a spelling of its own. ' +
    `min (default 2) hides groups with fewer uses in all. Most used groups first, at most ${MAX_GROUPS}; when there were more, more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TERMS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s name, such as guide/setup.json; first places name it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to read, each with its name',
      },
      min: { type: 'integer', minimum: 2, default: 2, description: 'hide groups with fewer uses than this, all spellings counted' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(clip(s));

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TERMS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TERMS_DOCS} { name, doc } entries`);
  if (Object.hasOwn(args, 'min') && !(Number.isSafeInteger(args.min) && args.min >= 2)) throw bad(`min must be a whole number from 2, not ${JSON.stringify(args.min)}`);
  const names = new Set();
  const sent = docs.map((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a string that is not empty`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    return { file: entry.name, blocks: Array.isArray(entry.doc) ? entry.doc : entry.doc.blocks };
  });
  const min = args.min ?? 2;
  const all = suggest(sent).filter((g) => g.uses >= min);
  const groups = all.slice(0, MAX_GROUPS).map((g) => ({
    winner: g.spellings[0].word,
    spellings: g.spellings.map((s) => ({ spelling: s.word, count: s.count, first: { name: s.file, path: s.path } })),
  }));
  return result(all.length > MAX_GROUPS ? { groups, more: all.length - MAX_GROUPS } : { groups }, false, 'terms');
}
