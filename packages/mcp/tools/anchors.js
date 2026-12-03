// SPDX-License-Identifier: Apache-2.0
// The anchors MCP tool. tools.js lists this file as the tool anchors, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { namesOf, removedSince } from '../../cli/commands/anchors.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 370;
export const help = "list a doc's #anchors, and name the ones an edit removed";
export const flow = 'packages/cli/commands/anchors.js namesOf, removedSince ─► { anchors: [{ anchor, kind, text, path }], removed? }';
export const readme = '| `anchors` | `doc`, optional `before` (the doc as it was) | `{ anchors: [{ anchor, kind, text, path }] }`, the names a `#link` can reach, as `portable-doc anchors` lists them: each heading\'s anchor (`kind: \'heading\'`, as `render --heading-ids` writes it, `text` its plain text) and each other block id (`kind: \'id\'`, `text` `null`), nested blocks too, with its block `path`; with `before` it also gives `removed: [{ anchor, was, closest }]`, as `portable-doc anchors --since` does: each anchor `before` had that `doc` has not, `was` its heading text then (`null` for a block id), `closest` the likely new anchor (a new heading at its place, else a close new name) or `null`, so an agent that renamed a heading keeps the old id or notes the move; the same docs give `removed: []`; a `doc` or `before` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List the names a #link can reach in a PortableDoc, as portable-doc anchors does: each heading anchor (as render --heading-ids writes it) and each block id, nested blocks too. ' +
    "Gives { anchors: [{ anchor, kind, text, path }] }: kind heading or id, text the heading's plain text (null for an id), path the block's JSON pointer. " +
    'With before, the doc as it was before an edit, it also gives removed: [{ anchor, was, closest }], as portable-doc anchors --since does: each anchor before had that doc has lost, ' +
    'was its heading text then (null for a block id), closest the likely new anchor or null. Links from outside to a removed anchor break; keep the old id on the block or note the new name. The same docs give removed: [].',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      before: { ...DOC, description: 'The doc as it was before the edit, the same shape; gives removed' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const has = Object.hasOwn(args, 'before');
  if (has) checkDoc(args.before, size, 'before');
  const now = namesOf(args.doc);
  const anchors = [...now].map(([anchor, n]) => ({ anchor, kind: n.heading === null ? 'id' : 'heading', text: n.heading, path: n.path }));
  return result(has ? { anchors, removed: removedSince(namesOf(args.before), now) } : { anchors }, false, 'anchors');
}
