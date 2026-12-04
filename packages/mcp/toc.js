// SPDX-License-Identifier: Apache-2.0
// The toc tool: a doc's toc block written or refreshed from its headings, as portable-doc toc writes it.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { findToc, writeToc } from '../cli/commands/toc.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const tocTool = (DOC, annotations) => ({
  name: 'toc',
  annotations,
  description:
    "Write or refresh a PortableDoc's toc block from its own headings, as portable-doc toc does, on a copy. " +
    'The items of the first toc block (nested ones too) become every heading, nested ones too, each { text, level, anchor }, the anchor the heading\'s id or the slug render with heading ids gives it. ' +
    'Gives { doc, changed, path, toc }: doc the doc with the toc written, changed false when the block was already current (what portable-doc toc --check judges), path the toc block\'s JSON pointer and toc the block. ' +
    'depth (1 to 6) and numbered: true set the block\'s depth and numbered fields. A doc without a toc block is InvalidParams; insert: true adds one after its first top-level heading, or at the top, as portable-doc toc does. ' +
    'A doc the new toc would leave invalid is a tool error with the validator\'s errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      depth: { type: 'integer', minimum: 1, maximum: 6, description: "set the block's depth: levels shown from the top one present, as portable-doc toc --depth" },
      numbered: { type: 'boolean', default: false, description: "true sets the block's numbered field, so it shows 1, 1.1, 2, as portable-doc toc --numbered" },
      insert: { type: 'boolean', default: false, description: 'true adds a toc block after the first top-level heading when the doc has none' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The toc reply for checked `args`: { ok, value }, value { doc, changed, path, toc } or the validator's errors. */
export function tocReply(args) {
  for (const key of ['numbered', 'insert']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const depth = Object.hasOwn(args, 'depth') ? args.depth : undefined;
  if (depth !== undefined && !(Number.isInteger(depth) && depth >= 1 && depth <= 6)) throw bad('depth must be a whole number from 1 to 6');
  const doc = structuredClone(args.doc);
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  if (args.insert !== true && !findToc(blocks)) throw bad('the doc has no toc block; add one ({ "type": "toc" }) where it should go, or call toc with insert: true to add it after the first heading');
  const { path, changed } = writeToc(blocks, { depth, numbered: args.numbered === true, insert: true });
  // As portable-doc toc: a changed doc that would not validate is not given.
  const checked = validate(doc);
  if (!checked.ok) {
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: 'the doc with this toc does not validate; explain turns the errors into words', errors: checked.errors, ...more } };
  }
  return { ok: true, value: { doc, changed, path, toc: findToc(blocks).block } };
}
