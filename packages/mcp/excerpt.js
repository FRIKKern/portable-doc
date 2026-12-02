// SPDX-License-Identifier: Apache-2.0
// The excerpt tool: a doc's first words on one line, for a meta description or a feed, as portable-doc excerpt --json writes it.

import { toExcerpt } from '@portable-doc/text';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { sectionKey } from '../cli/commands/excerpt.js';
import { clip } from './section.js';

export const EXCERPT_WORDS = 40;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const excerptTool = (DOC, annotations) => ({
  name: 'excerpt',
  annotations,
  description:
    `Give a PortableDoc's first words on one line, for a meta description, a feed item or a search snippet, as portable-doc excerpt --json writes it: { excerpt }, the first ${EXCERPT_WORDS} words of its readable text, ending in … when it cut. ` +
    'Code, tables, the toc, images and dividers are left out; a link keeps its words, a list its items\' words. ' +
    'words (1 to 500) and chars (20 to 1000, … included, cut after a whole word and never inside an emoji) set the length, as --words and --chars; given both, the shorter cut wins, and chars alone drops the 40-word default. ' +
    'section (a top-level heading\'s id or anchor, #anchor too) excerpts only the blocks under it, as --section. A doc with no words gives an empty excerpt. ' +
    'A length out of range, or a section the doc has not, is InvalidParams naming it (and the closest section and every one).',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: `At most this many words, as portable-doc excerpt --words (${EXCERPT_WORDS} when neither words nor chars is given)` },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'At most this many characters, … included, as portable-doc excerpt --chars' },
      section: { type: 'string', minLength: 1, description: 'Only the blocks under the top-level heading with this id or anchor (#anchor too), as portable-doc excerpt --section' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The excerpt reply for checked `args`: { excerpt }, the line portable-doc excerpt --json gives. */
export function excerptReply(args) {
  const has = (k) => Object.hasOwn(args, k);
  const want = { ...(has('words') ? { words: args.words } : has('chars') ? {} : { words: EXCERPT_WORDS }), ...(has('chars') ? { chars: args.chars } : {}) };
  try {
    toExcerpt([], want);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    const key = error.message.startsWith('toExcerpt: words') ? 'words' : 'chars';
    throw bad(`${error.message.replace(/^toExcerpt: /, '')}, not ${clip(String(JSON.stringify(args[key])))}`);
  }
  if (!has('section')) return { excerpt: toExcerpt(args.doc, want) };
  if (typeof args.section !== 'string' || args.section === '') throw bad("section must be a top-level heading's id or anchor, such as install or #install");
  const cut = sectionKey(args.doc, args.section);
  if (cut.missing) throw bad(cut.missing);
  return { excerpt: toExcerpt(args.doc, { ...want, section: cut.key }) };
}
