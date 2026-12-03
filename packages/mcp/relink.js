// SPDX-License-Identifier: Apache-2.0
// The relink tool: one address moved to another across a doc, as portable-doc relink --json lists and writes it,
// or every link on a host moved to a new host, as relink --domain does (relink-domain.js), in one doc or a set.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { addresses } from '../cli/link-list.js';
import { isPrefix, moved } from '../cli/commands/relink.js';
import { safeUrl } from '../text/util.js';
import { isSafeSrc } from './images.js';
import { MAX_IMAGES_DOCS, named } from './images-sets.js';
import { byHost, hostMove } from './relink-domain.js';
import { checkDoc } from './tool-kit.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const relinkTool = (DOC, annotations) => ({
  name: 'relink',
  annotations,
  description:
    'Move one address to another across a PortableDoc, for a page or image that moved, as portable-doc relink --write does, on a copy. ' +
    'Each address equal to from, or from#fragment (the fragment kept), in the places links reads (link marks, link nodes, and the href, src, poster and url of blocks, nested ones too) becomes to; ids, words and other addresses stay. ' +
    'With prefix: true every address under from moves under to, the rest of it kept; each prefix ends with / or is a whole scheme and host, such as https://docs.example. ' +
    'Gives { doc, moved: [{ path, from, to }] }, the rows portable-doc relink --json lists without their file: path the JSON pointer of the block. Nothing to move gives moved: [] and the doc as sent. ' +
    'When a site moves to a new domain, send from_host and to_host instead of from and to, as portable-doc relink --domain: every http and https address whose host is from_host (case folded) gets to_host, its scheme, user@, port, path, query and #fragment kept; ' +
    'include_subdomains: true moves hosts under it too, each keeping its own part (api.old.example to api.new.example), and https: true makes the scheme of each moved address https. Nothing is fetched. ' +
    `Send docs, 1 to ${MAX_IMAGES_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to relink a set in one call: ` +
    'it gives { docs: [{ name, doc }], moved: [{ name, path, from, to }] }, the docs sorted by name, the rows relink --json lists for files of those names (name for file). ' +
    'A to a reader would not follow (javascript:, //host, empty), from or prefix beside from_host, a host that is not a bare host, and doc and docs together are InvalidParams. The docs sent are not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_IMAGES_DOCS,
        description: 'instead of doc, a set of docs to relink in one call, each { name, doc }',
        items: {
          type: 'object',
          properties: { name: { type: 'string', description: 'a relative file name, such as guide/setup.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
      },
      from: { type: 'string', minLength: 1, description: 'the old address, such as ./old.json' },
      to: { type: 'string', minLength: 1, description: 'the new address, such as ./new.json' },
      prefix: { type: 'boolean', default: false, description: 'true moves every address under from to under to, as portable-doc relink --prefix' },
      from_host: { type: 'string', minLength: 1, description: 'instead of from, the old host, such as old.example.com: every http and https link on it moves to to_host, as portable-doc relink --domain' },
      to_host: { type: 'string', minLength: 1, description: 'with from_host, the new host, such as docs.example.com' },
      include_subdomains: { type: 'boolean', default: false, description: 'with from_host, true moves hosts under it too, as relink --include-subdomains' },
      https: { type: 'boolean', default: false, description: 'with from_host, true makes the scheme of each moved address https, as relink --https' },
    },
    required: [],
    additionalProperties: false,
  },
});

/** The move from and to make: an address to its new one, or null when it does not move. */
function addressMove(args) {
  const { from, to } = args;
  if (typeof from !== 'string' || from === '') throw bad('from must be a non-empty address, or give from_host and to_host');
  if (typeof to !== 'string' || to === '') throw bad('to must be a non-empty address');
  if (Object.hasOwn(args, 'prefix') && typeof args.prefix !== 'boolean') throw bad('prefix must be true or false');
  const prefix = args.prefix === true;
  if (prefix && !(isPrefix(from) && isPrefix(to))) throw bad('with prefix, each prefix ends with / or is a whole scheme and host, such as https://docs.example');
  // A link the renderer writes (safeUrl) or an image source a browser loads (isSafeSrc): anything else would break every place at once.
  if (safeUrl(to) === null && !isSafeSrc(to)) throw bad(`to ${JSON.stringify(to)} is not an address a reader follows: use http(s), mailto, tel, a relative path, /path, #anchor or ?query`);
  return (href) => moved(href, from, to, prefix);
}

/** `doc` relinked on a copy by `move`: { doc, moved: [{ path, from, to }] }. */
function relinkDoc(doc, move) {
  const copy = structuredClone(doc);
  const places = addresses(Array.isArray(copy) ? copy : copy.blocks)
    .map((a) => ({ ...a, to: move(a.href) }))
    .filter((a) => a.to !== null);
  for (const a of places) for (const set of a.sets) set(a.to);
  return { doc: copy, moved: places.map((a) => ({ path: a.path, from: a.href, to: a.to })) };
}

/** The relink reply: { doc, moved: [{ path, from, to }] }, or for docs { docs: [{ name, doc }], moved: [{ name, path, from, to }] }. */
export function relinkReply(args, size) {
  const many = Object.hasOwn(args, 'docs');
  if (many && Object.hasOwn(args, 'doc')) throw bad('doc and docs together: send one doc, or docs');
  const docs = many ? named(args.docs, size) : (checkDoc(args.doc, size), undefined);
  const move = byHost(args) ? hostMove(args) : addressMove(args);
  if (!docs) return relinkDoc(args.doc, move);
  const rows = [];
  const out = docs.map(({ name, doc }) => {
    const one = relinkDoc(doc, move);
    for (const row of one.moved) rows.push({ name, ...row });
    return { name, doc: one.doc };
  });
  return { docs: out, moved: rows };
}
