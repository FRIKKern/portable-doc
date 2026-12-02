// SPDX-License-Identifier: Apache-2.0
// The find MCP tool. tools.js lists this file as the tool find, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_MATCHES, SNIPPET, find } from '../find.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 120;
export const help = 'list the blocks whose text holds some words';
export const flow = 'each block\'s toPlainText ─► { matches: [{ id, type, path, snippet }], more? }';
export const readme = '| `find` | `doc`, `text` (the words) | `{ matches: [{ id, type, path, snippet }] }`: each block, nested ones too (in a list item, a section, a callout\'s body), whose plain text holds `text`, case-insensitive, with any run of whitespace as one space, and with accents, letters like `æ`, `ø`, `ß` and `ł`, curly quotes and dashes read as plain ones (`cafe` finds `Café`, `blabaer` finds `Blåbær`, `strasse` finds `Straße`, `don\'t` finds `don’t`), in document order, a block that holds others before them; `id` is the block\'s id or `null`, `path` its JSON pointer, `snippet` up to 80 characters of its own text around the first hit, never cutting an emoji; at most 100 matches, with `more` counting the rest; an empty or blank `text` is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Find the blocks of a PortableDoc whose plain text holds some words, nested blocks too, so an apply_ops edit can name the right id without reading the whole doc. ' +
    `Case-insensitive, and accents fold (cafe finds Café); a run of whitespace matches any run. Gives { matches: [{ id, type, path, snippet }] } in document order, a block that holds others before them: id is the block's id or null, path its JSON pointer, snippet up to ${SNIPPET} characters of its text around the first hit. ` +
    `At most ${MAX_MATCHES} matches; when there were more, more counts the rest. ` +
    'As portable-doc find: word: true matches the text only as whole words; regex, instead of text, matches a JavaScript regular expression (u and i flags) against the text as written; type keeps only blocks of that type, and with it text is optional.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      text: { type: 'string', minLength: 1, description: 'The words to find, such as pricing' },
      word: { type: 'boolean', default: false, description: 'true matches text only as whole words; not with regex' },
      regex: { type: 'string', minLength: 1, description: 'A JavaScript regular expression to match instead of text, such as [0-9]{3}-[0-9]{4}, as portable-doc find --regex; one that does not compile or matches empty text is refused' },
      type: { type: 'string', minLength: 1, description: 'Only blocks of this type, such as image or table, as portable-doc find --type' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

/** `source` as a regular expression (u and i flags), refused as portable-doc find --regex refuses it. */
function compile(source) {
  let pattern;
  try {
    pattern = new RegExp(source, 'iu');
  } catch (error) {
    throw bad(`regex does not compile: ${error.message}`);
  }
  if (pattern.test('')) throw bad(`regex ${JSON.stringify(source)} matches empty text, so every block would match`);
  return pattern;
}

/** `type` when it names a block type or an alias; else InvalidParams naming the closest. */
function knownType(type) {
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return type;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(type)}${near === undefined ? '' : `; Did you mean ${near}?`}`);
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const has = (k) => args[k] !== undefined;
  if (has('word') && typeof args.word !== 'boolean') throw bad('word must be true or false');
  if (has('regex') && has('text')) throw bad('give text or regex, not both');
  if (args.word && has('regex')) throw bad('word is for text; a regex marks its own word edges with \\b');
  if (args.word && !has('text')) throw bad('word needs text, the words to match whole');
  if (!has('text') && !has('regex') && !has('type')) throw bad('find needs text, regex or type');
  if (has('text') && typeof args.text !== 'string') throw bad('text must be a string');
  if (has('text') && args.text.trim() === '') throw bad('text must hold a word, not only whitespace');
  if (has('regex') && (typeof args.regex !== 'string' || args.regex === '')) throw bad('regex must be a JavaScript regular expression, such as [0-9]{3}-[0-9]{4}');
  if (has('type') && (typeof args.type !== 'string' || args.type === '')) throw bad('type must be a block type, such as image');
  const opts = { word: args.word === true, regex: has('regex') ? compile(args.regex) : undefined, type: has('type') ? knownType(args.type) : undefined };
  return result(find(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.text, opts), false, 'find');
}
