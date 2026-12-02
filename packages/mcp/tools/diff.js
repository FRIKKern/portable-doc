// SPDX-License-Identifier: Apache-2.0
// The diff MCP tool. tools.js lists this file as the tool diff, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { diffReply } from '../diff-ids.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 70;
export const help = 'compare two docs block by block';
export const flow = 'packages/cli/diff-core.js diffDocs ─► { same, summary, changes }';
export const readme = '| `diff` | `a`, `b` (two docs), optional `ignore_ids` (default `false`) | `{ same, summary: { added, removed, moved, changed, doc }, changes }`, the changes `portable-doc diff --json` gives: `{ kind, type, id, from, to, fields }` for each added, removed, moved or changed block (and `kind: \'doc\'` for the doc\'s own keys), with field and word changes; same docs give `{ same: true, changes: [] }`; `ignore_ids: true` matches and compares the blocks with every block id left out, nested ones too, as `portable-doc diff --ignore-ids` does, so a doc whose ids were filled again (by `ids`, or imported twice) gives `same: true`, and each change still names its block\'s `id`, from `a` for a removed block and from `b` for the rest; an `ignore_ids` that is not `true` or `false` is `InvalidParams`, and so is a side that is not a doc |';

export const schema = {
  annotations: LOCAL,
  description:
    'Compare two PortableDocs block by block, as portable-doc diff --json does: match the blocks, then name what was added, removed, moved and changed. ' +
    'Gives { same, summary: { added, removed, moved, changed, doc }, changes: [{ kind, type, id, from, to, fields }] }: kind is doc, added, removed, moved or changed; from and to are block indexes in a and b; ' +
    'fields are [{ path, from?, to? } | { path, words: [{ op, text }] }]. Same docs give { same: true, changes: [] }. Show a person what an edit did before saving it. With ignore_ids: true, blocks match and compare with every block id left out, nested ones too, as portable-doc diff --ignore-ids does, so a doc whose ids were filled again gives same: true; each change still names its block id, from a for a removed block and from b for the rest.',
  inputSchema: {
    type: 'object',
    properties: { a: { ...DOC, description: 'The doc before: an object with a blocks array, or a blocks array' }, b: { ...DOC, description: 'The doc after, the same shape' }, ignore_ids: { type: 'boolean', default: false, description: 'true matches and compares blocks without their ids, nested ones too' } },
    required: ['a', 'b'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.a, size, 'a');
  checkDoc(args.b, size, 'b');
  if (Object.hasOwn(args, 'ignore_ids') && typeof args.ignore_ids !== 'boolean') throw bad('ignore_ids must be true or false');
  return result(diffReply(args.a, args.b, args.ignore_ids === true), false, 'diff');
}
