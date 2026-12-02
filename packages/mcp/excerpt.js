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
    "Give a PortableDoc's first words on one line, for a meta description, a feed item or a search snippet, as portable-doc excerpt --json writes it: the first 40 words of its readable text, ending in … when it cut. " +
    'Code, tables, the toc, images and dividers are left out; a link keeps its words, a list its items\' words. ' +
    'words (1 to 500) and chars (20 to 1000, … included, cut after a whole word) set the length; given both, the shorter cut wins, and chars alone drops the 40-word default. ' +
    'section (a top-level heading\'s id or anchor, #anchor too) excerpts only the blocks under it. Gives { excerpt }, "" for a doc with no words. ' +
    'A length out of range, or a section the doc has not (naming the closest and every section), is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words, as portable-doc excerpt --words (40 when neither words nor chars is given)' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, as portable-doc excerpt --chars' },
      section: { type: 'string', minLength: 1, description: "a top-level heading's id or anchor (install or #install), as portable-doc excerpt --section" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The excerpt reply for checked `args`: { excerpt }. */
export function excerptReply(args) {
  const want = {};
  for (const key of ['words', 'chars']) if (Object.hasOwn(args, key)) want[key] = args[key];
  if (want.words === undefined && want.chars === undefined) want.words = 40;
  try {
    toExcerpt([], want);
  } catch (error) {
    if (error instanceof TypeError) throw bad(error.message.replace(/^toExcerpt: /, ''));
    throw error;
  }
  if (Object.hasOwn(args, 'section')) {
    if (typeof args.section !== 'string' || args.section === '') throw bad("section must be a top-level heading's id or anchor");
    const cut = sectionKey(args.doc, args.section);
    if (cut.missing) throw bad(cut.missing);
    want.section = cut.key;
  }
  return { excerpt: toExcerpt(args.doc, want) };
}
