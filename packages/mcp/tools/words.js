// SPDX-License-Identifier: Apache-2.0
// The words MCP tool. tools.js lists this file as the tool words, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { fold, topOf, wordList } from '../../cli/commands/words.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../../cli/doc-section.js';
import { named } from '../outline-sets.js';
import { MAX_WORDS_DOCS, wordSetRows } from '../words-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const MAX_WORDS = 2000;
export const MAX_TOP = 500;
export const SKIP_TYPES = ['code', 'code-tabs', 'terminal'];

export const order = 300;
export const help = 'list each distinct word of a doc with its count and first block, for spell checks';
export const flow = 'packages/cli/commands/words.js wordList ─► { words: [{ word, count, path }], more? }';
export const readme = `| \`words\` | \`doc\`, or \`docs\` (1 to ${MAX_WORDS_DOCS} \`{ name, doc }\`, names relative file names such as \`guide/setup.json\`), optional \`skip_types\` (block types, default \`["code", "code-tabs", "terminal"]\`, \`[]\` for none), optional \`known\` (words to leave out), optional \`min\` (a whole number from 1, default 1), optional \`top\` (a whole number from 1 to ${MAX_TOP}), optional \`bigrams\` (\`true\` or \`false\`, default \`false\`, with \`top\`) | \`{ words: [{ word, count, path }] }\`, the list \`portable-doc words --json\` prints for one doc: each distinct word of its plain text, most frequent first, then by word, case folded, counted once in the innermost block that holds it, \`path\` the JSON pointer of the first block holding it, so an agent fixes a misspelling with one \`apply_ops\` edit there; blocks of \`skip_types\` and every block inside them are left out, as \`--skip-type\` does, an alias standing for its type; \`known\` leaves those words out, as \`--not-in\` does, and \`min\` hides words seen fewer times, as \`--min\` does; at most ${MAX_WORDS} words, with \`more\` counting the rest; an unknown type, a \`min\` that is not a whole number from 1, or a \`known\` that is not a list of strings is \`InvalidParams\` naming it; \`docs\` gives \`{ words: [{ word, count, first: { name, path } }] }\`, one list across the set, the rows \`words <folder> --json\` prints for a folder holding those docs under those names, \`first\` the doc and block where each word is first seen, the docs sorted by name, with \`skip_types\`, \`known\`, \`min\` and the cap applying across the set, for a spell check of a whole set of notes; \`doc\` and \`docs\` together is \`InvalidParams\`; \`top\` N gives instead \`{ words: [{ word, count, share }] }\`, the N words used most, the list \`portable-doc words --top N --json\` prints for the doc, or for a folder holding \`docs\` under those names, from the same function: common words and code left out, blocks of \`skip_types\` too, a plural counted with its singular, \`share\` the count over all words rounded to 4 places, \`min\` hiding rows under it; \`bigrams: true\` counts two words side by side instead, as \`--bigrams\` does, so an agent tightening a doc's wording sees which words and phrases dominate it; \`bigrams\` without \`top\`, \`known\` with \`top\`, or a \`top\` that is not a whole number from 1 to ${MAX_TOP} is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    'List each distinct word of a PortableDoc with its count and the first block holding it, as portable-doc words --json does, for a spell check without reading the whole doc. ' +
    'Gives { words: [{ word, count, path }] }, most frequent first, then by word: a word is a run of letters and digits with single apostrophes or hyphens inside, case folded, counted once in the innermost block that holds it; ' +
    'path is the JSON pointer of the first block holding it, so a misspelling is fixed with one apply_ops edit there. ' +
    `skip_types (default ${SKIP_TYPES.join(', ')}; [] for none) leaves out blocks of those types and every block inside them, as --skip-type; known leaves out the words it lists, as --not-in; min hides words seen fewer times, as --min. ` +
    `At most ${MAX_WORDS} words; when there were more, more counts the rest. ` +
    `Send docs, 1 to ${MAX_WORDS_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to spell check a set of notes in one call: ` +
    'it gives { words: [{ word, count, first: { name, path } }] }, one list across the set, as portable-doc words <folder> --json lists a folder holding those docs under those names, ' +
    'first the doc and block where the word is first seen, the docs sorted by name; skip_types, known, min and the cap apply across the set. doc and docs together is InvalidParams. ' +
    `top N (1 to ${MAX_TOP}) gives instead { words: [{ word, count, share }] }, the N words the doc, or the docs together, use most, as portable-doc words --top N --json lists them: common words and code left out, a plural counted with its singular, share the count over all words; ` +
    'bigrams: true counts two words side by side instead, as --bigrams. bigrams without top, or known with top, is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_WORDS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; a word first seen there names it as first.name" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to list the words of together, as words <folder> does',
      },
      skip_types: { type: 'array', items: { type: 'string' }, default: SKIP_TYPES, description: 'block types left out with every block inside them, such as code or terminal; [] for none' },
      known: { type: 'array', items: { type: 'string' }, description: 'words to leave out, such as the project dictionary; case does not count' },
      min: { type: 'integer', minimum: 1, default: 1, description: 'hide words seen fewer times than this' },
      top: { type: 'integer', minimum: 1, maximum: MAX_TOP, description: 'list instead the N words used most, with their share of all words, as words --top N' },
      bigrams: { type: 'boolean', default: false, description: 'with top, count two words side by side instead, as words --bigrams' },
    },
    required: [],
    additionalProperties: false,
  },
};

const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** The block types `names` gives, each with its aliases; an alias stands for its type. Unknown is InvalidParams naming the closest. */
function skipTypes(names) {
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of names) {
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw bad(`skip_types: unknown block type ${JSON.stringify(clip(name))}${near === undefined ? '; the blocks tool lists them' : `, did you mean ${near}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  }
  return out;
}

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('words needs doc, or docs');
  if (one) checkDoc(args.doc, size);
  if (Object.hasOwn(args, 'skip_types') && !strings(args.skip_types)) throw bad('skip_types must be a list of block type names, such as ["code", "terminal"]');
  if (Object.hasOwn(args, 'known') && !strings(args.known)) throw bad('known must be a list of words');
  if (Object.hasOwn(args, 'min') && !(Number.isSafeInteger(args.min) && args.min >= 1)) throw bad(`min must be a whole number from 1, not ${JSON.stringify(args.min)}`);
  const skip = skipTypes(args.skip_types ?? SKIP_TYPES);
  const known = new Set((args.known ?? []).map((w) => fold(w.trim())));
  const min = args.min ?? 1;
  const topMode = Object.hasOwn(args, 'top');
  if (Object.hasOwn(args, 'bigrams') && typeof args.bigrams !== 'boolean') throw bad('bigrams must be true or false');
  if (topMode && !(Number.isSafeInteger(args.top) && args.top >= 1 && args.top <= MAX_TOP)) throw bad(`top must be a whole number from 1 to ${MAX_TOP}, not ${JSON.stringify(args.top)}`);
  if (args.bigrams && !topMode) throw bad('bigrams works only with top');
  if (topMode && Object.hasOwn(args, 'known')) throw bad('known does not go with top');
  if (topMode) {
    const docs = many ? named(args.docs, size).map(({ name, doc }) => ({ file: name, blocks: Array.isArray(doc) ? doc : doc.blocks })) : [{ file: '', blocks: Array.isArray(args.doc) ? args.doc : args.doc.blocks }];
    return result({ words: topOf(docs, skip, { top: args.top, min, bigrams: args.bigrams === true, perDoc: false }) }, false, 'words');
  }
  let rows, row;
  if (many) {
    rows = wordSetRows(args.docs, size, skip, known, min);
    row = (r) => ({ word: r.word, count: r.count, first: { name: r.places[0].file, path: r.places[0].path } });
  } else {
    const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
    rows = wordList([{ file: '', blocks }], skip).filter((r) => r.count >= min && !known.has(fold(r.word)));
    row = (r) => ({ word: r.word, count: r.count, path: r.places[0].path });
  }
  const words = rows.slice(0, MAX_WORDS).map(row);
  return result(rows.length > MAX_WORDS ? { words, more: rows.length - MAX_WORDS } : { words }, false, 'words');
}
