// SPDX-License-Identifier: Apache-2.0
// The excerpt tool: a doc's first words on one line, as portable-doc excerpt --json writes them.

import { toExcerpt } from '@portable-doc/text';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { sectionKey } from '../cli/commands/excerpt.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const excerptTool = (DOC, annotations) => ({
  name: 'excerpt',
  annotations,
  description:
    "Give a PortableDoc's first words on one line, for a meta description, a feed item or a search snippet, as portable-doc excerpt --json writes it. " +
    'Code, tables, the toc, images and dividers are left out; a link keeps its words, a list its items\' words; the line ends in … when it cut. ' +
    'Gives { excerpt }, empty for a doc with no words. words (1 to 500, 40 when neither words nor chars is given) and chars (20 to 1000, … included, cut after a whole word) set the length; given both, the shorter cut wins. ' +
    'section takes only the blocks under the top-level heading with that id or anchor (#anchor too); one the doc has not is InvalidParams naming the closest and every section.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words, as portable-doc excerpt --words' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, as portable-doc excerpt --chars' },
      section: { type: 'string', description: 'a top-level heading id or anchor (install or #install), as portable-doc excerpt --section' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The excerpt reply for checked `args`: { excerpt }. A bad length or section is InvalidParams. */
export function excerptReply(args) {
  const has = (key) => Object.hasOwn(args, key);
  const words = has('words') ? args.words : has('chars') ? undefined : 40;
  const want = { ...(words === undefined ? {} : { words }), ...(has('chars') ? { chars: args.chars } : {}), ...(has('section') ? { section: args.section } : {}) };
  try {
    toExcerpt([], want); // toExcerpt's own checks, as portable-doc excerpt reads its flags.
  } catch (error) {
    if (error instanceof TypeError) throw bad(error.message.replace(/^toExcerpt: /, ''));
    throw error;
  }
  if (!has('section')) return { excerpt: toExcerpt(args.doc, want) };
  const cut = sectionKey(args.doc, args.section);
  if (cut.missing) throw bad(cut.missing);
  return { excerpt: toExcerpt(args.doc, { ...want, section: cut.key }) };
}
