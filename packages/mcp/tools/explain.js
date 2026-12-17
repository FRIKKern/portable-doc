// SPDX-License-Identifier: Apache-2.0
// The explain MCP tool. tools.js lists this file as the tool explain, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { CODES, MAX_ERRORS, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { explain } from '../explain.js';
import { VALIDATE_DOC, LOCAL, bad, isMap, result } from '../tool-kit.js';

export const order = 30;
export const help = 'turn validate errors into plain words';
export const flow = 'reason codes + paths in plain words (CODES.md)';
export const readme = '| `explain` | `errors` (at most `MAX_ERRORS`), optional `doc` | `{ explanations: [{ code, path, where, under, text }] }`; with the doc, `under` is the plain text of the nearest top-level heading at or before the error\'s top-level block (else `null`, as it is with no doc), and an `unknown_block_type` text names the nearest real type (`Did you mean paragraph?`): the same name in other case, else the closest within 2 edits; a `missing_required_field` at a block\'s `/type` names the one type whose fields hold all the block\'s keys with the fewest extra (`Did you mean type "image"?` for `src` and `alt`), and nothing on no fit or a tie; a `duplicate_block_id` also gets `first`, the JSON pointer of the earlier block with that id, its text ending `The first block with this id is at block 1 (paragraph, id "a").`, so the right one is renamed (`null` with no doc) |';

function checkErrors(errors) {
  if (!Array.isArray(errors)) throw bad('errors must be an array');
  if (errors.length > MAX_ERRORS) throw bad(`errors holds more than ${MAX_ERRORS} entries`);
  errors.forEach((e, i) => {
    if (!isMap(e)) throw bad(`errors[${i}] must be an object`);
    if (!CODES.includes(e.code)) throw bad(`errors[${i}].code must be one of ${CODES.join(', ')}`);
    if (typeof e.path !== 'string' || (e.path !== '' && !e.path.startsWith('/')) || /~(?![01])/.test(e.path)) throw bad(`errors[${i}].path must be a JSON pointer`);
    let at = -1;
    for (let steps = 0; (at = e.path.indexOf('/', at + 1)) !== -1; steps++) {
      if (steps >= MAX_VALUE_DEPTH) throw bad(`errors[${i}].path has more than ${MAX_VALUE_DEPTH} steps`, 'too_large');
    }
    if (Object.hasOwn(e, 'message') && typeof e.message !== 'string') throw bad(`errors[${i}].message must be a string`);
  });
}

export const schema = {
  annotations: LOCAL,
  description: 'Turn validate errors into plain words: where in the doc, and why the code refuses it. Pass the doc too to name the blocks, to get the nearest real type for an unknown one, and under: the top-level heading each error sits under, or null.',
  inputSchema: {
    type: 'object',
    properties: {
      errors: {
        type: 'array',
        description: `the errors validate gave, at most ${MAX_ERRORS}, each { code, path, message? }`,
        maxItems: MAX_ERRORS,
        items: {
          type: 'object',
          properties: {
            code: { type: 'string', enum: [...CODES], description: `the error's code: ${CODES.join(', ')}` },
            path: { type: 'string', description: 'the JSON pointer validate gave, such as /blocks/0' },
            message: { type: 'string', description: "validate's own message, optional" },
          },
          required: ['code', 'path'],
        },
      },
      doc: VALIDATE_DOC,
    },
    required: ['errors'],
    additionalProperties: false,
  },
};

export function handler(args) {
  checkErrors(args.errors);
  return result({ explanations: explain(args.errors, args.doc) }, false, 'explain');
}
