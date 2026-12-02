// SPDX-License-Identifier: Apache-2.0
// The find MCP tool. tools.js lists this file as the tool find, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_MATCHES, SNIPPET, find } from '../find.js';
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
    `At most ${MAX_MATCHES} matches; when there were more, more counts the rest.`,
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, text: { type: 'string', minLength: 1, description: 'The words to find, such as pricing' } },
    required: ['doc', 'text'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (typeof args.text !== 'string') throw bad('text must be a string');
  if (args.text.trim() === '') throw bad('text must hold a word, not only whitespace');
  return result(find(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.text), false, 'find');
}
