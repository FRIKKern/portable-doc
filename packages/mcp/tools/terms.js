// SPDX-License-Identifier: Apache-2.0
// The terms MCP tool. tools.js lists this file as the tool terms, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { termGroups } from '../../cli/term-variants.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TERM_DOCS = 200;
export const MAX_GROUPS = 500;

export const order = 305;
export const help = 'group the spellings of one word that disagree across docs, such as email and e-mail, with counts and first places';
export const flow = 'packages/cli/term-variants.js termGroups ─► { groups: [{ winner, spellings: [{ spelling, count, first }] }], more? }';
export const readme = `| \`terms\` | \`docs\` (1 to ${MAX_TERM_DOCS} entries \`{ name, doc }\`), optional \`min\` (a whole number from 1, default 2) | \`{ groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }\`: each word written more than one way across the docs, spellings that differ only by case, hyphens or one space (\`email\` and \`e-mail\`, \`GitHub\` and \`Github\`, \`login\` and \`log in\`), most used group first, \`winner\` its most used spelling and \`spellings\` most used first, \`first\` the doc and JSON pointer of the block where each is first seen, so an agent fixes the set to one spelling with \`replace\`; a group used fewer than \`min\` times in all is left out; code, maths, terminal blocks, inline code and web or mail addresses are not words, and a capital that only starts a sentence is no variant; at most ${MAX_GROUPS} groups, with \`more\` counting the rest; a \`docs\` entry that is not \`{ name, doc }\`, a name used twice or a \`min\` that is not a whole number from 1 is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Find words spelled more than one way across a set of PortableDocs, before fixing them to one spelling. ' +
    'Gives { groups: [{ winner, spellings: [{ spelling, count, first: { name, path } }] }] }: spellings that differ only by case, hyphens or one space (email and e-mail, GitHub and Github, login and log in) are one group; ' +
    'groups most used first, winner the most used spelling, spellings most used first, first the doc name and JSON pointer of the block where the spelling is first seen. ' +
    'Code, maths, terminal blocks, inline code and web or mail addresses are left out; a capital that only starts a sentence counts for the spelling it capitalises. ' +
    `min (default 2) leaves out groups used fewer times in all. At most ${MAX_GROUPS} groups; when there were more, more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TERM_DOCS,
        description: `1 to ${MAX_TERM_DOCS} docs, each { name, doc }, name how the reply names it`,
        items: { type: 'object', properties: { name: { type: 'string' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      min: { type: 'integer', minimum: 1, default: 2, description: 'leave out groups used fewer times than this in all' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(typeof v === 'string' ? clip(v) : v);

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TERM_DOCS) throw bad(`docs must hold 1 to ${MAX_TERM_DOCS} { name, doc } entries`);
  if (Object.hasOwn(args, 'min') && !(Number.isSafeInteger(args.min) && args.min >= 1)) throw bad(`min must be a whole number from 1, not ${quoted(args.min)}`);
  const seen = new Set();
  const named = docs.map((item, i) => {
    if (!isMap(item) || !Object.hasOwn(item, 'doc')) throw bad(`docs[${i}] must be { name, doc }`);
    for (const key of Object.keys(item)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes name and doc, not ${quoted(key)}`);
    if (typeof item.name !== 'string' || item.name === '') throw bad(`docs[${i}].name must be a non-empty string, not ${quoted(item.name)}`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    return { name: item.name, blocks: Array.isArray(item.doc) ? item.doc : item.doc.blocks };
  });
  const all = termGroups(named, args.min ?? 2);
  const groups = all.slice(0, MAX_GROUPS).map(({ winner, spellings }) => ({ winner, spellings }));
  return result(all.length > MAX_GROUPS ? { groups, more: all.length - MAX_GROUPS } : { groups }, false, 'terms');
}
