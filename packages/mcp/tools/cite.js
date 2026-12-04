// SPDX-License-Identifier: Apache-2.0
// The cite MCP tool. tools.js lists this file as the tool cite, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { blockIds } from '../../cli/citations.js';
import { citeReport } from '../../cli/commands/cite.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_CITE_DOCS = 500;

export const order = 306;
export const help = 'check the [@key] citations across docs against a references doc: cited keys, missing ones with the closest key, unused references';
export const flow = 'packages/cli/commands/cite.js citeReport ─► { cited: [{ key, count, names }], missing: [{ key, count, names, closest }], unused: [key] }';
export const readme = `| \`cite\` | \`docs\` (1 to ${MAX_CITE_DOCS} entries \`{ name, doc }\`), optional \`references\` (the references doc: a block per entry, its id the citation key, as the BibTeX import writes it) | \`{ cited: [{ key, count, names }], missing: [{ key, count, names, closest }], unused: [key] }\`, what \`portable-doc cite --references --json\` lists for the same docs written as files named \`name\`: each \`[@key]\` citation as the Pandoc and Quarto imports keep them (inline code such as \`[@knuth1984, p. 4]\`), most cited first, \`names\` the docs citing it; missing, each key cited that no reference has, \`closest\` the reference within 2 edits or null; unused, each reference no doc cites and no missing key is closest to, in the references doc's order; without \`references\`, missing and unused are empty; nothing is read from disk and no doi or url is fetched; a \`docs\` entry that is not a doc or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Check the [@key] citations in 1 to ${MAX_CITE_DOCS} PortableDocs against a references doc, as portable-doc cite --references --json does for the same docs written as files named name. ` +
    'A citation is inline code as the Pandoc and Quarto imports keep it, such as [@knuth1984, p. 4] or [@a; @b]; the references doc has a block per entry, its id the citation key, as the BibTeX import writes it. ' +
    'Gives { cited: [{ key, count, names }], missing: [{ key, count, names, closest }], unused: [key] }: cited, the keys a reference has, most cited first, names the docs citing each; ' +
    'missing, the keys no reference has, closest the reference within 2 edits (null for none); unused, the references no doc cites and no missing key is closest to. ' +
    'Without references, every cited key is in cited and missing and unused are empty. Nothing is read from disk and no doi or url is fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_CITE_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The name this doc is listed under in names, such as papers/intro.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs whose citations to read, in order; names lists them in this order',
      },
      references: { ...DOC, description: 'The references doc: a block per entry, its id the citation key, as the BibTeX import writes it' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_CITE_DOCS) throw bad(`docs must be an array of 1 to ${MAX_CITE_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    if (typeof entry.name !== 'string' || entry.name === '') throw bad(`docs[${i}].name must be a non-empty string`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const refs = Object.hasOwn(args, 'references') ? args.references : undefined;
  if (refs !== undefined) checkDoc(refs, size, 'references');
  const report = citeReport(docs.map(({ name, doc }) => ({ file: name, doc })), refs === undefined ? null : blockIds(refs));
  const named = ({ docs: by, ...row }) => ({ ...row, names: by });
  return result({ cited: report.cited.map(named), missing: report.missing.map(named), unused: report.unused }, false, 'cite');
}
