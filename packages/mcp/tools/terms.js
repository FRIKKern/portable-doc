// SPDX-License-Identifier: Apache-2.0
// The terms MCP tool. tools.js lists this file as the tool terms, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { suggest } from '../../cli/commands/terms.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TERMS_DOCS = 200;
export const MAX_GROUPS = 500;
export const MIN_USES = 2;

export const order = 305;
export const help = 'group spellings that disagree across docs, such as email and e-mail, with counts and first places';
export const flow = 'packages/cli/commands/terms.js suggest ─► { groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }], more? }';
export const readme = `| \`terms\` | \`docs\` (1 to ${MAX_TERMS_DOCS} entries \`{ name, doc }\`), optional \`min\` (the least uses for a group, a whole number from 1, default ${MIN_USES}) | \`{ groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }\`, the groups \`portable-doc terms --suggest --json\` lists for the same docs written as files named \`name\`: words that differ only by case, a hyphen or a space (\`email\` and \`e-mail\`, \`Github\` and \`GitHub\`, \`login\` and \`log in\`), each group with two spellings or more, the most used first and \`winner\` that one; \`count\` its uses, \`first\` the doc and block JSON pointer where it is first seen; code, maths, terminal blocks and addresses are left out, and a capital at a sentence start is not a spelling of its own; groups with fewer than \`min\` uses are left out, the most used group first; at most ${MAX_GROUPS} groups, with \`more\` counting the rest; a \`docs\` entry that is not a doc or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Find the spellings that disagree across 1 to ${MAX_TERMS_DOCS} PortableDocs, as portable-doc terms --suggest --json does for the same docs written as files named name, before fixing them to one with replace. ` +
    'Words that differ only by case, a hyphen or a space (email and e-mail, Github and GitHub, login and log in) form a group; each group with two spellings or more is given, most used group first. ' +
    'Gives { groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }: spellings most used first, winner the first, first the doc name and block JSON pointer where it is first seen. ' +
    'Code, maths, terminal blocks and addresses are left out; a capital at a sentence start is not a spelling of its own. ' +
    `min (default ${MIN_USES}) leaves out groups with fewer uses. At most ${MAX_GROUPS} groups; when there were more, more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TERMS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The name first gives for this doc, such as guide.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to read, in order; a tie keeps this order',
      },
      min: { type: 'integer', minimum: 1, default: MIN_USES, description: 'leave out groups used fewer times than this, all spellings together' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TERMS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TERMS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  if (Object.hasOwn(args, 'min') && !(Number.isSafeInteger(args.min) && args.min >= 1)) throw bad(`min must be a whole number from 1, not ${JSON.stringify(args.min)}`);
  const min = args.min ?? MIN_USES;
  const found = suggest(docs.map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks }))).filter((g) => g.uses >= min);
  const groups = found.slice(0, MAX_GROUPS).map(({ spellings }) => ({
    winner: spellings[0].word,
    spellings: spellings.map((s) => ({ spelling: s.word, count: s.count, first: { name: s.file, path: s.path } })),
  }));
  return result(found.length > MAX_GROUPS ? { groups, more: found.length - MAX_GROUPS } : { groups }, false, 'terms');
}
