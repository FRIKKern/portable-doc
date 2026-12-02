// SPDX-License-Identifier: Apache-2.0
// The words tool: each distinct word of a doc with its count and first block, as portable-doc words lists them.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { fold, wordList } from '../cli/commands/words.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const MAX_ROWS = 2000;
export const SKIP_TYPES = ['code', 'terminal'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const wordsTool = (DOC, annotations) => ({
  name: 'words',
  annotations,
  description:
    "List each distinct word of a PortableDoc's plain text with its count, as portable-doc words --json does for one doc, so an agent spell-checks a doc without reading it whole. " +
    'A word is a run of letters and digits in any script, with single apostrophes or hyphens inside it; case does not count. A word is counted once, in the innermost block that holds it. ' +
    `Gives { words: [{ word, count, path }] }, most frequent first, then by word: path the JSON pointer of the first block holding it, so a misspelling is fixed with one apply_ops edit there. At most ${MAX_ROWS} rows; more counts the rows left out. ` +
    `skip_types leaves out blocks of those types and every block inside them (default ${SKIP_TYPES.join(' and ')}; [] for none, as the CLI without --skip-type). known leaves those words out, as --not-in; min hides words seen fewer times, as --min. An unknown type is InvalidParams naming the closest.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_TYPES, description: 'block types to leave out with every block inside them, as portable-doc words --skip-type; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'allowed words to leave out, case not counting, as the file portable-doc words --not-in reads' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than min times, as portable-doc words --min' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The block types `names` gives, each with its aliases (an alias stands for its type), as words --skip-type reads them. */
function skipSet(names) {
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) throw bad('skip_types must be a list of block types, such as ["code", "terminal"], or [] for none');
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of names) {
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw bad(`skip_types: no block type ${JSON.stringify(clip(name))}${near === undefined ? '; call blocks with no argument for the list' : `; Did you mean ${JSON.stringify(near)}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  }
  return out;
}

/** The words reply for checked `args`: { words: [{ word, count, path }], more? }. */
export function wordsReply(args) {
  const skip = skipSet(Object.hasOwn(args, 'skip_types') ? args.skip_types : SKIP_TYPES);
  let known = null;
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known) || args.known.some((w) => typeof w !== 'string')) throw bad('known must be a list of words');
    known = new Set(args.known.map((w) => fold(w.trim())));
  }
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!Number.isInteger(min) || min < 1) throw bad('min must be a whole number from 1');
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  const words = rows.slice(0, MAX_ROWS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return rows.length > MAX_ROWS ? { words, more: rows.length - MAX_ROWS } : { words };
}
