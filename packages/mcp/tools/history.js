// SPDX-License-Identifier: Apache-2.0
// The history MCP tool. tools.js lists this file as the tool history, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { cellBudget } from '../../cli/diff-core.js';
import { measurePair, sectionRows, versionOf } from '../../cli/history-core.js';
import { clip } from '../../cli/doc-section.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

export const MAX_HISTORY_VERSIONS = 200;

export const order = 410;
export const help = 'list what changed from each version of a doc to the next, newest first: words and blocks added, removed, moved and changed';
export const flow = 'packages/cli/history-core.js measurePair, sectionRows ─► { rows }';
export const readme = `| \`history\` | \`versions\` (2 to ${MAX_HISTORY_VERSIONS} entries \`{ label, doc }\`, oldest first), optional \`section\` (a heading's \`#anchor\` or id) | \`{ rows: [{ label, words: { added, removed }, blocks: { added, removed, moved, changed }, note }] }\`, newest first, each version against the one before (the oldest against an empty doc), as \`portable-doc history --json\` counts commits: blocks matched as \`diff\` matches them, words counted on the plain text; a version that is not a doc gets \`note\` and null counts, and so does the version after it; with \`section\`, \`{ rows: [{ label, heading, words }] }\`, only the versions that changed that top-level heading's section, the heading followed back through a rename as \`history --section\` follows it, versions that are not docs passed over; no git and no files; a list of fewer than 2 or more than ${MAX_HISTORY_VERSIONS} versions, an entry that is not \`{ label, doc }\` and a \`section\` the newest version lacks are \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    `List what changed from each version of a PortableDoc to the next, for 2 to ${MAX_HISTORY_VERSIONS} versions sent oldest first as { label, doc }, as portable-doc history --json lists the commits of a doc, with no git. ` +
    'Gives { rows: [{ label, words: { added, removed }, blocks: { added, removed, moved, changed }, note }] }, newest first: each version against the one before, the oldest against an empty doc. Blocks are matched as diff matches them (by id, else by content) and words are counted on the plain text, a matched block by a word diff. ' +
    'A version that is not a doc gets a note and null counts, and the version after it a note too. ' +
    'With section (a top-level heading\'s #anchor or id in the newest version), gives { rows: [{ label, heading, words }] }: only the versions that changed that section, the heading followed back through a rename by its id, else by the block match, else by the closest heading text, and the list stops at the version where the section first appears; versions that are not docs are passed over.',
  inputSchema: {
    type: 'object',
    properties: {
      versions: {
        type: 'array',
        minItems: 2,
        maxItems: MAX_HISTORY_VERSIONS,
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', minLength: 1, description: 'The version\'s name, such as draft 3 or a date; its row gives it back' },
            doc: { description: 'The doc at this version: an object with a blocks array, or a blocks array; any other value gets a note' },
          },
          required: ['label', 'doc'],
          additionalProperties: false,
        },
        description: 'The versions of one doc, oldest first',
      },
      section: { type: 'string', minLength: 1, description: 'A top-level heading\'s #anchor or id in the newest version: list only the versions that changed its section' },
    },
    required: ['versions'],
    additionalProperties: false,
  },
};

const EMPTY = { blocks: [], rest: {} };
const quoted = (s) => JSON.stringify(clip(s));

export function handler(args) {
  const { versions, section } = args;
  if (!Array.isArray(versions) || versions.length < 2 || versions.length > MAX_HISTORY_VERSIONS) throw bad(`versions must be an array of 2 to ${MAX_HISTORY_VERSIONS} { label, doc } entries, oldest first`);
  versions.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`versions[${i}] must be an object { label, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'label' && key !== 'doc') throw bad(`versions[${i}] takes no key ${quoted(key)}; it takes label, doc`);
    if (typeof entry.label !== 'string' || entry.label === '') throw bad(`versions[${i}].label must be a non-empty string`);
    if (!Object.hasOwn(entry, 'doc')) throw bad(`versions[${i}] needs doc`);
  });
  if (section !== undefined && (typeof section !== 'string' || section === '')) throw bad('section must be a heading\'s #anchor or id');
  const read = versions.map(({ label, doc }) => ({ row: { label }, doc: versionOf(doc) }));
  // One word-diff budget for the whole call, so 200 long versions cost what one diff can.
  const budget = cellBudget();
  if (section === undefined) {
    const rows = read.map((v, i) => ({ label: v.row.label, ...measurePair(i ? read[i - 1].doc : EMPTY, v.doc, 'version', budget) }));
    return result({ rows: rows.reverse() }, false, 'history');
  }
  const found = sectionRows(read.filter((v) => !v.doc.note).reverse(), section, false, budget);
  if (found.rows === undefined) throw bad(`no section ${quoted(section)} in the newest version that is a doc${found.near ? `; did you mean ${quoted(found.near)}?` : ''}`);
  return result({ rows: found.rows }, false, 'history');
}
