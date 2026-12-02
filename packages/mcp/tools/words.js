// SPDX-License-Identifier: Apache-2.0
// The words MCP tool. tools.js lists this file as the tool words, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { listTypes } from '../../cli/commands/types.js';
import { fold, skipTypes, wordList } from '../../cli/commands/words.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const MAX_WORDS = 5000; // rows in one reply; `more` counts the rest
export const SKIP_DEFAULT = ['code', 'code-tabs', 'terminal'];

export const order = 185;
export const help = 'list each distinct word of a doc with its count and first block, for a spell check';
export const flow = 'packages/cli/commands/words.js wordList ─► { words: [{ word, count, path }], more }';
export const readme = '| `words` | `doc`, `skip_types` (optional block types, default `code`, `code-tabs`, `terminal`; `[]` for none), `known` (optional list of allowed words), `min` (optional, default 1) | `{ words: [{ word, count, path }], more }`: each distinct word of the doc\'s plain text, most frequent first, then by word, as `portable-doc words --json` lists them, `path` the JSON pointer of the first block holding it, which `get` and `apply_ops` take, so an agent fixes a misspelling with one edit; a word counts once, in the innermost block that holds it, and case does not count; blocks of a `skip_types` type and every block inside them are left out (an alias stands for its type), as `--skip-type` does; a word in `known` is left out, as `--not-in` does; a word seen fewer than `min` times is left out; at most 5,000 rows, `more` counting the rest; an unknown type, a `known` entry that is not a string or a `min` that is not a whole number from 1 is `InvalidParams` naming it |';

export const schema = {
  annotations: LOCAL,
  description:
    "List each distinct word of a PortableDoc's plain text with its count and the JSON pointer of the first block holding it, as portable-doc words --json does, for a spell check without reading the whole doc. " +
    'Gives { words: [{ word, count, path }], more }, most frequent first, then by word; a word counts once, in the innermost block that holds it, and case does not count. ' +
    'path is what get and apply_ops take, so a misspelling is fixed with one edit. ' +
    "skip_types leaves out blocks of those types and every block inside them (default code, code-tabs and terminal, so code identifiers stay out; [] for none). " +
    'known lists allowed words to leave out, as --not-in does, so only new or misspelled words remain. min hides words seen fewer times. ' +
    `At most ${MAX_WORDS} rows; more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_DEFAULT, description: 'block types left out with every block inside them; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'allowed words, left out of the list (case does not count)' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than this many times' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const show = (v) => (typeof v === 'string' ? JSON.stringify(clip(v)) : JSON.stringify(v) ?? String(v));

/** The block types `names` leaves out, each with its aliases; InvalidParams for an unknown one, naming the closest. */
function skipped(names) {
  if (!Array.isArray(names)) throw bad(`skip_types must be a list of block types, not ${show(names)}`);
  const { blocks, aliases } = listTypes();
  const types = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of names) {
    if (typeof name !== 'string' || !types.includes(name)) {
      const near = typeof name === 'string' ? closest(name, types) : undefined;
      throw bad(`skip_types: unknown block type ${show(name)}${near === undefined ? '' : `, did you mean ${near}?`}`);
    }
    for (const type of skipTypes(name)) out.add(type);
  }
  return out;
}

/** The words reply for `args`: { words: [{ word, count, path }], more }. */
export function wordsReply(args) {
  const min = Object.hasOwn(args, 'min') ? args.min : 1;
  if (!Number.isSafeInteger(min) || min < 1) throw bad(`min must be a whole number from 1, not ${show(min)}`);
  const skip = skipped(Object.hasOwn(args, 'skip_types') ? args.skip_types : SKIP_DEFAULT);
  let known = null;
  if (Object.hasOwn(args, 'known')) {
    if (!Array.isArray(args.known)) throw bad(`known must be a list of words, not ${show(args.known)}`);
    const i = args.known.findIndex((w) => typeof w !== 'string');
    if (i >= 0) throw bad(`known[${i}] must be a word, not ${show(args.known[i])}`);
    known = new Set(args.known.map((w) => fold(w.trim())));
  }
  const array = Array.isArray(args.doc);
  const rows = wordList([{ file: '', blocks: array ? args.doc : args.doc.blocks }], skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  // The walk names blocks from /blocks; a doc sent as a bare blocks array starts at /.
  const words = rows.slice(0, MAX_WORDS).map((r) => ({ word: r.word, count: r.count, path: array ? r.places[0].path.slice('/blocks'.length) : r.places[0].path }));
  return { words, more: rows.length - words.length };
}

export const handler = (args, size) => (checkDoc(args.doc, size), result(wordsReply(args), false, 'words'));
