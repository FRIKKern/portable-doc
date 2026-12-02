// SPDX-License-Identifier: Apache-2.0
// The ids MCP tool. tools.js lists this file as the tool ids, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { fillIds } from '../../cli/commands/ids.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 50;
export const help = 'give every block without an id a stable one';
export const flow = 'packages/cli/commands/ids.js fillIds on a copy ─► { doc, added: [{ path, id }] }';
export const readme = '| `ids` | `doc` | `{ doc, added: [{ path, id }] }`, the doc as `portable-doc ids` writes it: every block without an id gets a unique one, nested blocks too, a heading a slug of its text (`setup`, `setup-2`), any other block its type and a number (`list-1`); ids already set are kept, and `added` lists each new id with its block\'s path. The doc sent is not changed. Call it before `apply_ops` on a doc whose blocks have no ids |';

export const schema = {
  annotations: LOCAL,
  description:
    'Give every block of a PortableDoc that has no id a unique one, nested blocks too, as portable-doc ids writes it, so apply_ops can name each block. ' +
    'Gives { doc, added: [{ path, id }] }: a heading gets a slug of its text (setup, setup-2), any other block its type and a number (list-1, paragraph-2); ids already set are kept. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const doc = structuredClone(args.doc);
  const added = fillIds(doc);
  return result({ doc, added }, false, 'ids');
}
