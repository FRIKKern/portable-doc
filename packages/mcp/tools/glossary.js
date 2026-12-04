// SPDX-License-Identifier: Apache-2.0
// The glossary MCP tool. tools.js lists this file as the tool glossary, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { hrefFrom } from '../../cli/commands/glossary.js';
import { clip } from '../../cli/doc-section.js';
import { glossaryReport, glossaryTerms, MIN_DOCS } from '../../cli/glossary.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_GLOSSARY_DOCS = 200;
const GLOSSARY_NAME = 'glossary.json';

export const order = 450;
export const help = "link each glossary term's first use in each doc to its definition; list unused terms and undefined jargon";
export const flow = 'packages/cli/glossary.js glossaryReport ─► { links: [{ file, path, term, anchor, href }], unused: [term], undefined: [{ word, docs }], docs? }';
export const readme = `| \`glossary\` | \`docs\` (1 to ${MAX_GLOSSARY_DOCS} entries \`{ name, doc }\`), \`glossary\` (the glossary doc), optional \`glossary_name\` (its path beside the names, default \`${GLOSSARY_NAME}\`) and \`link\` (default false) | \`{ links: [{ file, path, term, anchor, href }], unused: [term], undefined: [{ word, docs }] }\`, what \`portable-doc glossary --glossary <glossary_name> --json\` prints for the same docs written as files named \`name\`: a term is a level-2 heading or a table body row's first cell, aliases from an \`Also:\` line; links is each term's first use in each doc's text (whole words, any case, the longest term first; headings, code and links left out), \`href\` the glossary's path from the doc and the term's anchor; unused the terms no doc uses; undefined the words with two capitals or more used in ${MIN_DOCS} docs or more that no term names; with \`link\`, \`docs\` holds each doc changed, its first uses made links to their definitions with their marks and ids kept; a \`docs\` entry that is not a doc or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Link the glossary terms in 1 to ${MAX_GLOSSARY_DOCS} PortableDocs to their definitions in the team's glossary doc, as portable-doc glossary --json does for the same docs written as files named name. ` +
    'A term is a level-2 heading of the glossary, or the first cell of a table body row; an "Also: a, b" line under the heading or in another cell of the row gives its aliases. ' +
    'Gives { links: [{ file, path, term, anchor, href }], unused: [term], undefined: [{ word, docs }] }: links, each term\'s first use in each doc\'s text (whole words, any case, the longest term first; headings, code and links left out), path the block JSON pointer, href the glossary\'s path from the doc (glossary_name) and the term\'s anchor; ' +
    `unused, the terms no doc uses; undefined, the words with two capitals or more (API, GitHub) used in ${MIN_DOCS} docs or more that no term or alias names, most docs first. ` +
    'With link: true, docs also holds each doc changed, its first uses made links to href, marks and ids kept. Nothing is read from disk.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_GLOSSARY_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The name this doc is listed under as file, such as guides/deploy.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to read, in order; links lists them in this order',
      },
      glossary: { ...DOC, description: 'The glossary doc: a term per level-2 heading or table body row, aliases on an "Also:" line' },
      glossary_name: { type: 'string', minLength: 1, default: GLOSSARY_NAME, description: 'The glossary doc\'s path beside the docs\' names, which each href leads to' },
      link: { type: 'boolean', default: false, description: 'also give docs: each doc changed, its first uses made links to their definitions' },
    },
    required: ['docs', 'glossary'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_GLOSSARY_DOCS) throw bad(`docs must be an array of 1 to ${MAX_GLOSSARY_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  checkDoc(args.glossary, size, 'glossary');
  const name = Object.hasOwn(args, 'glossary_name') ? args.glossary_name : GLOSSARY_NAME;
  if (typeof name !== 'string' || name === '') throw bad('glossary_name must be a non-empty string, such as glossary.json');
  if (Object.hasOwn(args, 'link') && typeof args.link !== 'boolean') throw bad(`link must be true or false, not ${args.link === null ? 'null' : `a ${Array.isArray(args.link) ? 'list' : typeof args.link}`}`);
  const link = args.link === true;
  // The docs sent stay as they are: --link changes copies.
  const held = docs.filter((d) => d.name !== name).map((d) => ({ file: d.name, doc: link ? structuredClone(d.doc) : d.doc }));
  const report = glossaryReport(held, glossaryTerms(args.glossary), { hrefOf: hrefFrom(name), link });
  const out = { links: report.links, unused: report.unused, undefined: report.undefined };
  if (link) out.docs = held.filter((d) => report.changed.includes(d.file)).map((d) => ({ name: d.file, doc: d.doc }));
  return result(out, false, 'glossary');
}
