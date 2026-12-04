// SPDX-License-Identifier: Apache-2.0
// The blame MCP tool. tools.js lists this file as the tool blame, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { blameRows } from '../../cli/blame-walk.js';
import { asDoc } from '../../cli/diff-core.js';
import { clip } from '../../cli/doc-section.js';
import { LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_BLAME_VERSIONS = 200;

export const order = 420;
export const help = 'name, for each block of the newest of the versions sent, the label of the version that last changed it';
export const flow = 'packages/cli/blame-walk.js blameRows ─► { blocks: [{ path, type, words, label }] }';
export const readme = `| \`blame\` | \`versions\` (2 to ${MAX_BLAME_VERSIONS} entries \`{ label, doc }\`, oldest first), optional \`deep\` (default \`false\`), optional \`section\` (a top-level heading's id, slug or anchor) | \`{ blocks: [{ path, type, words, label }] }\`, one row per top-level block of the newest version that is a doc, \`label\` the oldest version from which the block is unchanged, what \`portable-doc blame --json\` gives with the versions committed in order and commits in place of labels: blocks matched as \`diff\` matches them and compared as canonical JSON, so a version that only re-indents changes no block; a version that is not a doc is skipped; \`deep: true\` adds nested blocks, each after its top-level block; \`section\` keeps that heading and its blocks; no file is read and no git runs; a list outside 2 to ${MAX_BLAME_VERSIONS}, an entry without a label, no version that is a doc, or a section the newest version lacks (naming the closest heading) is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Blame a doc an agent has edited over several turns: given 2 to ${MAX_BLAME_VERSIONS} versions { label, doc }, oldest first, name for each block of the newest version the label of the version that last changed it, ` +
    'as portable-doc blame --json does with the versions committed in order and commits in place of labels. Blocks are matched between versions as portable-doc diff matches them (by id, else by content) and compared as canonical JSON, so a version that only re-indents or reorders keys changes no block. ' +
    'Gives { blocks: [{ path, type, words, label }] }: path the block\'s JSON pointer in the newest version, type its type, words its first words, label the oldest version from which it is unchanged. ' +
    'A version whose doc is not a doc is skipped, and the newest version that is a doc is the one blamed. deep: true adds nested blocks, each after its top-level block; section (a top-level heading\'s id, slug or anchor, #anchor too) keeps that heading and its blocks. ' +
    'Nothing is read from disk and no git runs.',
  inputSchema: {
    type: 'object',
    properties: {
      versions: {
        type: 'array',
        minItems: 2,
        maxItems: MAX_BLAME_VERSIONS,
        items: {
          type: 'object',
          properties: { label: { type: 'string', minLength: 1, description: 'What names this version in the reply, such as turn 3' }, doc: { description: 'The doc at this version; a value that is not a doc is skipped' } },
          required: ['label', 'doc'],
          additionalProperties: false,
        },
        description: 'The versions of one doc, oldest first',
      },
      deep: { type: 'boolean', default: false, description: 'true adds nested blocks, each after its top-level block' },
      section: { type: 'string', description: 'Only the top-level heading with this id, slug or anchor (#anchor too) and its blocks' },
    },
    required: ['versions'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { versions } = args;
  if (!Array.isArray(versions) || versions.length < 2 || versions.length > MAX_BLAME_VERSIONS) throw bad(`versions must be an array of 2 to ${MAX_BLAME_VERSIONS} { label, doc } entries, oldest first`);
  const list = versions.map((entry, i) => {
    if (!isMap(entry)) throw bad(`versions[${i}] must be an object { label, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'label' && key !== 'doc') throw bad(`versions[${i}] takes no key ${JSON.stringify(clip(key))}; it takes label, doc`);
    if (typeof entry.label !== 'string' || entry.label === '') throw bad(`versions[${i}].label must be a non-empty string`);
    if (!Object.hasOwn(entry, 'doc')) throw bad(`versions[${i}] needs doc`);
    const doc = asDoc(entry.doc);
    if (doc) checkDoc(entry.doc, size, `versions[${i}].doc`);
    return { commit: entry.label, doc };
  });
  if (Object.hasOwn(args, 'deep') && typeof args.deep !== 'boolean') throw bad('deep must be true or false');
  if (Object.hasOwn(args, 'section') && typeof args.section !== 'string') throw bad('section must be a string: a top-level heading\'s id, slug or anchor');
  const blamed = blameRows(list, { deep: args.deep === true, section: args.section });
  if (!blamed) throw bad('no version holds a doc: an object with a blocks array, or a blocks array');
  if (blamed.missing) throw bad(blamed.missing);
  return result({ blocks: blamed.rows.map(({ path, type, words, commit }) => ({ path, type, words, label: commit })) }, false, 'blame');
}
