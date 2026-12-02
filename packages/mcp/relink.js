// SPDX-License-Identifier: Apache-2.0
// The relink tool: one address moved to another across a doc, as portable-doc relink --json lists and writes it.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { addresses } from '../cli/link-list.js';
import { isPrefix, moved } from '../cli/commands/relink.js';
import { safeUrl } from '../text/util.js';
import { isSafeSrc } from './images.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const relinkTool = (DOC, annotations) => ({
  name: 'relink',
  annotations,
  description:
    'Move one address to another across a PortableDoc, for a page or image that moved, as portable-doc relink --write does, on a copy. ' +
    'Each address equal to from, or from#fragment (the fragment kept), in the places links reads (link marks, link nodes, and the href, src, poster and url of blocks, nested ones too) becomes to; ids, words and other addresses stay. ' +
    'With prefix: true every address under from moves under to, the rest of it kept; each prefix ends with / or is a whole scheme and host, such as https://docs.example. ' +
    'Gives { doc, moved: [{ path, from, to }] }, the rows portable-doc relink --json lists without their file: path the JSON pointer of the block. Nothing to move gives moved: [] and the doc as sent. ' +
    'A to a reader would not follow (javascript:, //host, empty) is InvalidParams. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      from: { type: 'string', minLength: 1, description: 'the old address, such as ./old.json' },
      to: { type: 'string', minLength: 1, description: 'the new address, such as ./new.json' },
      prefix: { type: 'boolean', default: false, description: 'true moves every address under from to under to, as portable-doc relink --prefix' },
    },
    required: ['doc', 'from', 'to'],
    additionalProperties: false,
  },
});

/** The relink reply for checked `args`: { doc, moved: [{ path, from, to }] }. */
export function relinkReply(args) {
  const { from, to } = args;
  if (typeof from !== 'string' || from === '') throw bad('from must be a non-empty address');
  if (typeof to !== 'string' || to === '') throw bad('to must be a non-empty address');
  if (Object.hasOwn(args, 'prefix') && typeof args.prefix !== 'boolean') throw bad('prefix must be true or false');
  const prefix = args.prefix === true;
  if (prefix && !(isPrefix(from) && isPrefix(to))) throw bad('with prefix, each prefix ends with / or is a whole scheme and host, such as https://docs.example');
  // A link the renderer writes (safeUrl) or an image source a browser loads (isSafeSrc): anything else would break every place at once.
  if (safeUrl(to) === null && !isSafeSrc(to)) throw bad(`to ${JSON.stringify(to)} is not an address a reader follows: use http(s), mailto, tel, a relative path, /path, #anchor or ?query`);
  const doc = structuredClone(args.doc);
  const places = addresses(Array.isArray(doc) ? doc : doc.blocks)
    .map((a) => ({ ...a, to: moved(a.href, from, to, prefix) }))
    .filter((a) => a.to !== null);
  for (const a of places) for (const set of a.sets) set(a.to);
  return { doc, moved: places.map((a) => ({ path: a.path, from: a.href, to: a.to })) };
}
