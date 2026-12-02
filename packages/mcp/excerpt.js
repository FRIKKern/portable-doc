// SPDX-License-Identifier: Apache-2.0
// The excerpt tool: a doc's first words on one line, as portable-doc excerpt --json writes it, for a meta description.

import { toExcerpt } from '@portable-doc/text';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { sectionKey } from '../cli/commands/excerpt.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const excerptTool = (DOC, annotations) => ({
  name: 'excerpt',
  annotations,
  description:
    "A PortableDoc's first words on one line, ending in … when it cut, as portable-doc excerpt --json writes it for one doc: the line a meta description, feed item or search snippet needs, without reading the doc. " +
    'Code, tables, the toc, images and dividers are left out; a link keeps its words, a list its items\' words. ' +
    'words (1 to 500) caps the words, 40 when neither words nor chars is given; chars (20 to 1000) caps the characters, … included, cut after a whole word and never inside an emoji; given both, the shorter cut wins. ' +
    'section, a top-level heading\'s id or anchor (install or #install), excerpts only the blocks under it. ' +
    "Gives { excerpt }; a doc with no words gives ''. A number out of range, or a section the doc has not, is InvalidParams naming it and, for a section, the closest one and every one.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words, as --words (40 when neither words nor chars is given)' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, as --chars' },
      section: { type: 'string', description: "a top-level heading's id or anchor, such as install or #install, as --section" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The excerpt reply for `args` with a checked doc: { excerpt }, the line portable-doc excerpt writes. */
export function excerptReply(args) {
  const has = (k) => Object.hasOwn(args, k);
  const want = { ...(has('words') ? { words: args.words } : has('chars') ? {} : { words: 40 }), ...(has('chars') ? { chars: args.chars } : {}), ...(has('section') ? { section: args.section } : {}) };
  try {
    toExcerpt([], want);
  } catch (error) {
    if (error instanceof TypeError) throw bad(`${error.message.replace(/^toExcerpt: /, '')}, got ${JSON.stringify(args[/^toExcerpt: (\w+)/.exec(error.message)?.[1]] ?? null)}`);
    throw error;
  }
  if (want.section === undefined) return { excerpt: toExcerpt(args.doc, want) };
  const cut = sectionKey(args.doc, want.section);
  if (cut.missing) throw bad(cut.missing);
  return { excerpt: toExcerpt(args.doc, { ...want, section: cut.key }) };
}
