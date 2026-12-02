// SPDX-License-Identifier: Apache-2.0
// The words tool: each distinct word of a doc with its count and its first block, as portable-doc words lists them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { fold, wordList } from '../cli/commands/words.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const MAX_WORD_ROWS = 2000;
export const SKIP_TYPES = ['code', 'code-tabs', 'terminal'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const quote = (v) => JSON.stringify(clip(String(v)));

export const wordsTool = (DOC, annotations) => ({
  name: 'words',
  annotations,
  description:
    'List each distinct word of a PortableDoc\'s plain text, nested blocks too, for a spell check, as portable-doc words --json does for one doc: most frequent first, then by word. ' +
    'A word is a run of letters and digits in any script, with single apostrophes or hyphens inside it; case does not count, and a word is counted once, in the innermost block that holds it. ' +
    `Gives { words: [{ word, count, path }] }, path the JSON pointer of the first block holding the word, so a misspelling is fixed with one apply_ops edit there; at most ${MAX_WORD_ROWS} rows, with more counting the rest. ` +
    `skip_types leaves out blocks of those types and every block inside them (default ${SKIP_TYPES.join(', ')}; [] for none), as --skip-type; known leaves out the words it lists, as --not-in; min hides words seen fewer times, as --min. ` +
    'An unknown type or a bad min is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_TYPES, description: 'block types to leave out with every block inside them, as portable-doc words --skip-type; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'allowed words to leave out, case not counting, as the file portable-doc words --not-in reads' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than this many times, as portable-doc words --min' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The types `names` lists, each with its aliases; an alias stands for its type. An unknown one is InvalidParams. */
function skipSet(names) {
  if (!Array.isArray(names)) throw bad('skip_types must be an array of block types');
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  names.forEach((name, i) => {
    if (typeof name !== 'string') throw bad(`skip_types[${i}] must be a block type, a string`);
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw bad(`skip_types[${i}]: unknown block type ${quote(name)}${near === undefined ? '; call blocks for the list' : `; did you mean ${quote(near)}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  });
  return out;
}

/** The words reply for checked `args`: { words: [{ word, count, path }], more? }. */
export function wordsReply(args) {
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!(Number.isInteger(min) && min >= 1)) throw bad(`min must be a whole number from 1, not ${typeof min === 'string' ? quote(min) : typeof min === 'number' ? String(min) : typeof min}`);
  const skip = skipSet(Object.hasOwn(args, 'skip_types') ? args.skip_types : SKIP_TYPES);
  const known = new Set();
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known)) throw bad('known must be an array of words');
    args.known.forEach((w, i) => {
      if (typeof w !== 'string') throw bad(`known[${i}] must be a word, a string`);
      known.add(fold(w.trim()));
    });
  }
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && !known.has(fold(r.word)));
  const words = rows.slice(0, MAX_WORD_ROWS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return rows.length > MAX_WORD_ROWS ? { words, more: rows.length - MAX_WORD_ROWS } : { words };
}
