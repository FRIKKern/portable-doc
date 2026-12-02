// SPDX-License-Identifier: Apache-2.0
// The words tool: each distinct word of a doc with its count and first block, as portable-doc words lists it, for a spell check.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { fold, wordList } from '../cli/commands/words.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const MAX_WORD_ROWS = 5000;
export const SKIP_TYPES = ['code', 'terminal'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const wordsTool = (DOC, annotations) => ({
  name: 'words',
  annotations,
  description:
    "List each distinct word of a PortableDoc's plain text, most frequent first, then by word, as portable-doc words --json does for one doc: the way to spell-check a doc without reading it all. " +
    'A word is a run of letters and digits in any script, with single apostrophes or hyphens inside it; case does not count (Unicode case folding), and a word is counted once, in the innermost block that holds it. ' +
    "Gives { words: [{ word, count, path }] }: word lowercased, count how often the doc holds it, path the JSON pointer of the first block holding it, so a misspelling is fixed with one apply_ops edit to that block. " +
    `skip_types leaves blocks of those types out, and every block inside them, as --skip-type (default ${SKIP_TYPES.join(' and ')}, so code samples stay out; [] for none; an alias stands for its type). ` +
    'known leaves those words out, as --not-in a word list, so only new or misspelled words are listed; min hides words seen fewer than min times. ' +
    `At most ${MAX_WORD_ROWS} rows; more counts the rows left out. An unknown block type or a bad min is InvalidParams naming it.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_TYPES, description: 'block types to leave out with every block inside them, as portable-doc words --skip-type; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'words to leave out, any case, as the --not-in word list' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than this many times, as --min' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The block types `names` gives, each with its aliases, an alias standing for its type, as --skip-type reads them. */
function skipSet(names) {
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) throw bad('skip_types must be an array of block types such as code');
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of names) {
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw bad(`skip_types: unknown block type ${JSON.stringify(clip(name))}${near === undefined ? '; call blocks for the list' : `; did you mean ${near}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  }
  return out;
}

/** The words reply for `args` with a checked doc: { words: [{ word, count, path }] }, with more when rows were left out. */
export function wordsReply(args) {
  const skip = skipSet(Object.hasOwn(args, 'skip_types') ? args.skip_types : SKIP_TYPES);
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!Number.isInteger(min) || min < 1) throw bad(`min must be a whole number from 1, got ${JSON.stringify(min)}`);
  let known = null;
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known) || args.known.some((w) => typeof w !== 'string')) throw bad('known must be an array of words');
    known = new Set(args.known.map((w) => fold(w.trim())));
  }
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  const words = rows.slice(0, MAX_WORD_ROWS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return rows.length > MAX_WORD_ROWS ? { words, more: rows.length - MAX_WORD_ROWS } : { words };
}
