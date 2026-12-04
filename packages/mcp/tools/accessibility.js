// SPDX-License-Identifier: Apache-2.0
// The accessibility MCP tool. tools.js lists this file as the tool accessibility, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { WEIGHTS, accessibilityRows } from '../../cli/commands/accessibility.js';
import { MAX_LINT_DOCS as MAX_DOCS } from '../lint-sets.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

const weights = Object.entries(WEIGHTS).map(([kind, points]) => `${kind} ${points}`).join(', ');

export const order = 460;
export const help = 'score each doc sent from 0 to 100 for readers on screen readers and keyboards, with the fixes that help most';
export const flow = 'packages/cli/commands/accessibility.js accessibilityRows ─► { accessibility: [{ doc, score, findings, top }] }';
export const readme = `| \`accessibility\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` a relative path such as \`guide/setup.json\`) | \`{ accessibility: [{ doc, score, findings: [{ kind, count, points, problems }], top: [{ kind, gain, fix }] }] }\`, the list \`portable-doc accessibility --json\` prints for a folder holding those docs under those names, lowest score first: 100 less each finding's points (${weights}), down to 0; nothing is written; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Score each doc sent from 0 to 100 for readers using screen readers and keyboards, as portable-doc accessibility --json does for a folder holding them under their names. ' +
    `lint's own image-alt, link-words, table-head, heading-jump, link-vague, alt-filename, alt-long and alt-repeated rules, plus caption-alt (a captioned figure's image with no alt), lang (meta.lang missing or not a BCP 47 tag) and top-heading (no h1, or more than one); each finding takes its points off 100: ${weights}. ` +
    'Gives { accessibility: [{ doc, score, findings: [{ kind, count, points, problems: [{ path, message }] }], top: [{ kind, gain, fix }] }] }, lowest score first, top the three fixes that raise the score most. Nothing is read, written or fetched.',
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
  // In name order, as the folder walk sorts the files it finds, so ties fall as the CLI's do.
  const sorted = [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return result({ accessibility: accessibilityRows(sorted.map((d) => ({ file: d.name, doc: d.doc }))) }, false, 'accessibility');
}
