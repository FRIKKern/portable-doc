// SPDX-License-Identifier: Apache-2.0
// The outline MCP tool. tools.js lists this file as the tool outline, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { outline, pick } from '../../cli/commands/outline.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 90;
export const help = 'list the headings with their levels and block paths';
export const flow = 'packages/cli/commands/outline.js outline ─► { headings: [{ level, text, path, id }] }';
export const readme = '| `outline` | `doc`, optional `anchors` (default `false`: `true` adds each heading\'s `anchor`) | `{ headings: [{ level, text, path, id }] }`, the list `portable-doc outline --json` prints: every heading, nested ones too (in a section, a callout\'s body, a tab), in document order, `level` 1 to 6, `text` its plain text, `path` its JSON pointer and `id` its block id or `null`, so an agent finds the section to read with `section` or edit with `apply_ops` without reading the whole doc; a doc without headings gives `{ headings: [] }`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "List the headings of a PortableDoc, nested ones too (in a section, a callout's body, a tab), as portable-doc outline --json does, so the section to read or edit is found without reading the whole doc. " +
    'Gives { headings: [{ level, text, path, id }] } in document order: level 1 to 6, text the heading\'s plain text, path its JSON pointer such as /blocks/5/slots/body/0, id its block id or null. ' +
    'A doc without headings gives { headings: [] }. Read a top-level one with section, or edit any with apply_ops. ' +
    'anchors: true adds each heading\'s anchor, as portable-doc outline --anchors --json: install for the link #install, the key get and render section take.',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, anchors: { type: 'boolean', default: false, description: "true adds anchor, each heading's page anchor such as install (the link #install)" } },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'anchors') && typeof args.anchors !== 'boolean') throw bad('anchors must be true or false');
  const headings = outline(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  return result({ headings: args.anchors ? pick(headings, { anchors: true }).headings : headings }, false, 'outline');
}
