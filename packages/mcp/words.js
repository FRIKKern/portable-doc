// SPDX-License-Identifier: Apache-2.0
// The words tool: a doc's distinct words with their counts and first block, for a spell check, as portable-doc words lists them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { fold, wordList } from '../cli/commands/words.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const MAX_WORD_ROWS = 2000;
// The types portable-doc words --help suggests leaving out, so code identifiers stay off a spell check.
export const SKIP_TYPES = ['code', 'code-tabs', 'terminal'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const quoted = (s) => JSON.stringify(clip(String(s)));

export const wordsTool = (DOC, annotations) => ({
  name: 'words',
  annotations,
  description:
    "List each distinct word of a PortableDoc's plain text, for a spell check, as portable-doc words --json does for one doc: most frequent first, then by word. " +
    'A word is a run of letters and digits in any script, with single apostrophes or hyphens inside it; case does not count (Unicode case folding); a word is counted once, in the innermost block that holds it. ' +
    `Gives { words: [{ word, count, path }] }: path the JSON pointer of the first block holding the word, so a misspelling is fixed with one apply_ops edit there; at most ${MAX_WORD_ROWS} rows, and when there were more, more: how many were left out. ` +
    `skip_types leaves out blocks of those types and every block inside them (default ${SKIP_TYPES.join(', ')}; [] leaves none out), as --skip-type; known leaves those words out, case ignored, as --not-in; min hides words seen fewer times, as --min. ` +
    'An unknown block type or a min that is not a whole number from 1 is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_TYPES, description: 'Block types to leave out with every block inside them, aliases too, as portable-doc words --skip-type; [] leaves none out' },
      known: { type: 'array', items: { type: 'string' }, description: 'Words to leave out of the list, case ignored, as the file portable-doc words --not-in reads' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'Hide words seen fewer than min times, as portable-doc words --min' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The block types `names` stand for, each with its aliases, as portable-doc words --skip-type reads them. */
function skipSet(names) {
  if (!Array.isArray(names)) throw bad('skip_types must be an array of block types, such as ["code", "terminal"]');
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  names.forEach((name, i) => {
    if (typeof name !== 'string') throw bad(`skip_types[${i}] must be a block type, a string`);
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw bad(`skip_types[${i}]: unknown block type ${quoted(name)}${near === undefined ? '; call blocks for the list' : `; did you mean ${quoted(near)}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  });
  return out;
}

/** The words reply for checked `args`: { words, more? }. */
export function wordsReply(args) {
  const skip = skipSet(Object.hasOwn(args, 'skip_types') ? args.skip_types : SKIP_TYPES);
  let known = null;
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known)) throw bad('known must be an array of words');
    args.known.forEach((w, i) => {
      if (typeof w !== 'string') throw bad(`known[${i}] must be a word, a string`);
    });
    known = new Set(args.known.map((w) => fold(w.trim())));
  }
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!Number.isSafeInteger(min) || min < 1) throw bad(`min must be a whole number from 1, not ${clip(String(JSON.stringify(min)))}`);
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  const words = rows.slice(0, MAX_WORD_ROWS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return { words, ...(rows.length > MAX_WORD_ROWS ? { more: rows.length - MAX_WORD_ROWS } : {}) };
}
