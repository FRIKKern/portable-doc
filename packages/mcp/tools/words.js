// SPDX-License-Identifier: Apache-2.0
// The words MCP tool. tools.js lists this file as the tool words, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { closest } from '../../cli/shared.js';
import { listTypes } from '../../cli/commands/types.js';
import { fold, wordList } from '../../cli/commands/words.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 164;
export const help = 'list each distinct word of a doc with its count and first block, for a spell check';
export const flow = 'packages/cli/commands/words.js wordList ─► { words: [{ word, count, path }], more }';
export const readme = '| `words` | `doc`, optional `skip_types` (block types left out with every block inside them; default `code`, `code-tabs` and `terminal`, `[]` for none), `known` (words left out, as `--not-in`), `min` (a whole number from 1, default 1) | `{ words: [{ word, count, path }], more }`, the rows `portable-doc words --skip-type … --not-in … --min … --json` lists for the doc, most frequent first, then by word: case does not count, a word is counted once in the innermost block holding it, and `path` is the JSON pointer of the first block holding it, which `apply_ops` takes to fix a misspelling; at most 2000 rows, `more` how many more there are; an unknown type (naming the closest), a `known` that is not a list of strings, or a `min` that is not a whole number from 1 is `InvalidParams` |';

export const MAX_WORDS = 2000;
const DEFAULT_SKIP = ['code', 'code-tabs', 'terminal'];

export const schema = {
  annotations: LOCAL,
  description:
    "List each distinct word of a PortableDoc's plain text with its count and the block it is first seen in, as portable-doc words --json does, so a spell check reads a word list rather than the whole doc. " +
    'Gives { words: [{ word, count, path }], more }: most frequent first, then by word; a word is a run of letters and digits in any script with single apostrophes or hyphens inside it, case does not count, and it is counted once, in the innermost block that holds it. ' +
    'path is the JSON pointer of the first block holding the word, which apply_ops takes, so a misspelling is fixed with one edit. ' +
    `skip_types leaves out blocks of those types and every block inside them (default ${DEFAULT_SKIP.join(', ')}; [] for none; an alias stands for its type); known leaves out those words, as a project dictionary; min hides words seen fewer times. ` +
    `At most ${MAX_WORDS} rows; more counts the rest. An unknown type, a known that is not a list of strings or a min that is not a whole number from 1 is InvalidParams naming it.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      skip_types: { type: 'array', items: { type: 'string' }, default: DEFAULT_SKIP, description: 'block types left out, with every block inside them; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'words to leave out, such as a project dictionary; case does not count' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer than this many times' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const shownValue = (v) => (Array.isArray(v) ? 'an array' : typeof v === 'object' && v !== null ? 'an object' : typeof v === 'string' ? JSON.stringify(clip(v)) : String(v));

const strings = (name, v) => {
  if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) throw bad(`${name} must be a list of strings, not ${Array.isArray(v) ? 'a list holding ' + shownValue(v.find((s) => typeof s !== 'string')) : shownValue(v)}`);
  return v;
};

/** The block types `names` stands for, each with its aliases; an unknown name is InvalidParams naming the closest. */
function skipTypes(names) {
  const { blocks, aliases } = listTypes();
  const all = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of names) {
    if (!all.includes(name)) {
      const near = closest(name, all);
      throw bad(`skip_types: unknown block type ${JSON.stringify(clip(name))}${near === undefined ? '' : `, did you mean ${near}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  }
  return out;
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const skip = skipTypes(args.skip_types === undefined ? DEFAULT_SKIP : strings('skip_types', args.skip_types));
  const known = new Set(args.known === undefined ? [] : strings('known', args.known).map(fold));
  const min = args.min ?? 1;
  if (!Number.isInteger(min) || min < 1) throw bad(`min must be a whole number from 1, not ${shownValue(min)}`);
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && !known.has(fold(r.word)));
  const words = rows.slice(0, MAX_WORDS).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  return result({ words, more: rows.length - words.length }, false, 'words');
}
