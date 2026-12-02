// SPDX-License-Identifier: Apache-2.0
// The split tool: a doc cut into one doc per top-level heading of one level, as portable-doc split writes it.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { partFiles } from '../cli/commands/split.js';
import { isHeading, levelOf } from '../cli/commands/outline.js';
import { indexDoc } from '../cli/split-index.js';
import { relinkParts } from '../cli/split-links.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

export const splitTool = (DOC, annotations) => ({
  name: 'split',
  annotations,
  description:
    'Cut a long PortableDoc into pages, as portable-doc split does, on a copy: its top-level blocks are cut at each heading of level (1 to 6, default 2), one doc per part. ' +
    'Gives { parts: [{ name, title, doc }] }: name the file split would write (NN-<slug of the heading>.json, 00-intro.json for the blocks before the first heading), title the part\'s title (the doc\'s title and the heading\'s text) or null, doc the part, which keeps the doc\'s other keys. ' +
    'A #link whose heading or block went to another part becomes ./<name>#<its anchor there>, and one whose anchor changes in its own part follows it, as split does; keep_links: true leaves every address as it was. ' +
    'index: true adds index, the doc split --index writes as index.json: the doc\'s title, a heading and a list linking each part. ' +
    'A doc with no heading at that level is InvalidParams. A reply too big to send is a tool error naming the part count; nothing is cut. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      level: { type: 'integer', minimum: 1, maximum: 6, default: 2, description: 'the heading level to cut at, as portable-doc split --level' },
      keep_links: { type: 'boolean', default: false, description: 'true leaves every address as it was, as portable-doc split --keep-links' },
      index: { type: 'boolean', default: false, description: 'true adds the index doc portable-doc split --index writes' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The split reply for checked `args`: { parts: [{ name, title, doc }], index? }. */
export function splitReply(args) {
  for (const key of ['keep_links', 'index']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const level = Object.hasOwn(args, 'level') ? args.level : 2;
  if (!(Number.isInteger(level) && level >= 1 && level <= 6)) throw bad('level must be a whole number from 1 to 6');
  // A copy: relinkParts rewrites the parts' links in place, and finds each target by its block.
  const doc = structuredClone(Array.isArray(args.doc) ? { blocks: args.doc } : args.doc);
  if (!doc.blocks.some((b) => isMap(b) && typeof b.type === 'string' && isHeading(b) && levelOf(b) === level)) {
    throw bad(`the doc has no top-level heading of level ${level} to cut at; call outline to see its headings, or give another level`);
  }
  const out = partFiles(doc, level, '');
  if (args.keep_links !== true) relinkParts(doc.blocks, out);
  const parts = out.map((o) => ({ name: path.basename(o.file), title: typeof o.doc.title === 'string' ? o.doc.title : null, doc: o.doc }));
  if (args.index !== true) return { parts };
  return { parts, index: indexDoc(typeof doc.title === 'string' ? doc.title.trim() : '', out) };
}
