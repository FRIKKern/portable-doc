// SPDX-License-Identifier: Apache-2.0
// The words tool: each distinct word of a doc with its count and first block, as portable-doc words lists them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { fold, skipTypes, wordList } from '../cli/commands/words.js';
import { UsageError } from '../cli/shared.js';
import { clip } from './section.js';

export const MAX_WORD_ROWS = 5000;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const wordsTool = (DOC, annotations) => ({
  name: 'words',
  annotations,
  description:
    "List each distinct word of a PortableDoc's plain text, for a spell check, as portable-doc words --json does for one doc: most frequent first, then by word. " +
    'A word is a run of letters and digits in any script, with single apostrophes or hyphens inside it; case does not count, and a word counts once, in the innermost block that holds it. ' +
    "Gives { words: [{ word, count, path }] }: path the JSON pointer of the first block holding the word, so a misspelling is fixed with one apply_ops edit to that block. " +
    "skip_types leaves out blocks of those types and every block inside them, as --skip-type (none by default; ['code', 'code-tabs', 'terminal'] keeps identifiers out of a spell check). " +
    'known, the words to leave out (a project dictionary), as --not-in; min hides words seen fewer times, as --min. ' +
    `At most ${MAX_WORD_ROWS} rows; more counts the rows left out. An unknown type or a bad min is InvalidParams naming it.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string', minLength: 1 }, default: [], description: "block types to leave out with every block inside them, such as ['code', 'terminal'], as portable-doc words --skip-type" },
      known: { type: 'array', items: { type: 'string' }, description: 'allowed words to leave out of the list, case not counting, as portable-doc words --not-in' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than this many times, as portable-doc words --min' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The block types `names` sends, each with its aliases, or InvalidParams naming an unknown one. */
function skipped(names) {
  if (!Array.isArray(names)) throw bad('skip_types must be an array of block types');
  names.forEach((n, i) => {
    if (typeof n !== 'string' || n.trim() === '' || n.includes(',')) throw bad(`skip_types[${i}] must be one block type, such as code`);
  });
  if (!names.length) return new Set();
  try {
    return skipTypes(names.join(','));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    throw bad(`skip_types: ${error.message.replace(/\n.*$/s, '')}; ${/Did you mean/.test(error.message) ? error.message.split('\n')[1] : 'call blocks for the list'}`);
  }
}

/** The words reply for checked `args`: { words: [{ word, count, path }], more? }. */
export function wordsReply(args) {
  const skip = skipped(Object.hasOwn(args, 'skip_types') ? args.skip_types : []);
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!Number.isInteger(min) || min < 1) throw bad(`min must be a whole number from 1, not ${JSON.stringify(min)}`);
  let known = null;
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known)) throw bad('known must be an array of words');
    args.known.forEach((w, i) => {
      if (typeof w !== 'string') throw bad(`known[${i}] must be a string, not ${JSON.stringify(clip(String(w)))}`);
    });
    known = new Set(args.known.map((w) => fold(w.trim())));
  }
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  const words = rows.slice(0, MAX_WORD_ROWS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return rows.length > MAX_WORD_ROWS ? { words, more: rows.length - MAX_WORD_ROWS } : { words };
}
