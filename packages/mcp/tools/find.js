// SPDX-License-Identifier: Apache-2.0
// The find MCP tool. tools.js lists this file as the tool find, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_MATCHES, SNIPPET, find } from '../find.js';
import { clip } from '../../cli/doc-section.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { MATCH_TIME_MS, MAX_PATTERN, withinTime } from '../time-limit.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 120;
export const help = 'list the blocks whose text holds some words';
export const flow = 'each block\'s toPlainText ─► { matches: [{ id, type, path, snippet }], more? }';
export const readme = '| `find` | `doc`, `text` (the words) or `regex` (a JavaScript regular expression), optional `word` (default `false`: `true` matches `text` only as a whole word), optional `type` (only blocks of that type) | `{ matches: [{ id, type, path, snippet }] }`: each block, nested ones too (in a list item, a section, a callout\'s body), whose plain text holds `text`, case-insensitive, with any run of whitespace as one space, and with accents, letters like `æ`, `ø`, `ß` and `ł`, curly quotes and dashes read as plain ones (`cafe` finds `Café`, `blabaer` finds `Blåbær`, `strasse` finds `Straße`, `don\'t` finds `don’t`), in document order, a block that holds others before them; `id` is the block\'s id or `null`, `path` its JSON pointer, `snippet` up to 80 characters of its own text around the first hit, never cutting an emoji; at most 100 matches, with `more` counting the rest; an empty or blank `text`, a `text` or `regex` over 4096 characters, or matching that runs past 500 ms (a `regex` such as `(a+)+$` that backtracks without end is stopped, so later calls still answer), is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Find the blocks of a PortableDoc whose plain text holds some words, nested blocks too, so an apply_ops edit can name the right id without reading the whole doc. ' +
    `Case-insensitive, and accents fold (cafe finds Café); a run of whitespace matches any run. Gives { matches: [{ id, type, path, snippet }] } in document order, a block that holds others before them: id is the block's id or null, path its JSON pointer, snippet up to ${SNIPPET} characters of its text around the first hit. ` +
    `At most ${MAX_MATCHES} matches; when there were more, more counts the rest. ` +
    'As portable-doc find --regex and --type: regex matches a JavaScript regular expression (u and i flags) instead of text; type keeps only blocks of that type, and alone lists every one; word matches text only as a whole word. Give text, regex or type. A text or regex over 4096 characters, and matching that runs past 500 ms (such as the regex (a+)+$, which backtracks without end; it is stopped), are InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      text: { type: 'string', minLength: 1, description: 'The words to find, such as pricing' },
      regex: { type: 'string', minLength: 1, description: 'A JavaScript regular expression to match instead of text, such as [0-9]{3}-[0-9]{4}; not with text or word' },
      word: { type: 'boolean', default: false, description: 'true matches text only as a whole word: no letter, digit or _ next to it; not with regex' },
      type: { type: 'string', minLength: 1, description: 'Only blocks of this type, such as image or table; with no text and no regex, every block of it' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

// The pattern regex compiles to, refused as portable-doc find --regex refuses it.
function compile(source) {
  if (typeof source !== 'string' || source === '') throw bad('regex must be a regular expression, such as TODO|FIXME');
  let pattern;
  try {
    pattern = new RegExp(source, 'iu');
  } catch (error) {
    throw bad(`regex: ${error.message}`);
  }
  if (pattern.test('')) throw bad(`regex ${JSON.stringify(clip(source))} matches empty text, so every block would match`);
  return pattern;
}

// A type portable-doc find --type takes: a block type or alias, else the closest one named.
function checkType(type) {
  if (typeof type !== 'string' || type === '') throw bad('type must be a block type, such as image');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(type))}; ${near === undefined ? 'the blocks tool lists them' : `Did you mean ${JSON.stringify(near)}?`}`, 'unknown_name');
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const has = (key) => Object.hasOwn(args, key);
  if (!has('text') && !has('regex') && !has('type')) throw bad('find needs text, regex or type');
  if (has('text') && typeof args.text !== 'string') throw bad('text must be a string');
  if (has('text') && args.text.trim() === '') throw bad('text must hold a word, not only whitespace');
  if (has('word') && typeof args.word !== 'boolean') throw bad('word must be true or false');
  if (has('regex') && has('text')) throw bad('give text or regex, not both: regex matches instead of the words');
  if (has('regex') && args.word) throw bad('word cannot go with regex; write \\b in the pattern');
  if (args.word && !has('text')) throw bad('word applies to text; give the words to find');
  // A pattern is compiled before the clock can stop it, so its length is capped first.
  for (const key of ['text', 'regex']) if (typeof args[key] === 'string' && args[key].length > MAX_PATTERN) throw bad(`${key} is ${args[key].length} characters; at most ${MAX_PATTERN} are matched`);
  if (has('type')) checkType(args.type);
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const work = () => find(blocks, args.text, { regex: has('regex') ? compile(args.regex) : undefined, type: args.type, word: args.word === true });
  // Matching runs under a hard time limit, words too: the server answers one call at a time, a pattern may backtrack
  // without end, such as (a+)+$, and even plain words cost the text's length times theirs.
  const said = has('regex') ? args.regex : args.text;
  const timeout = () =>
    bad(`matching ${JSON.stringify(clip(String(said ?? '')))} took longer than ${MATCH_TIME_MS} ms, so it was stopped; ${has('regex') ? 'a pattern with a repeat inside a repeat, such as (a+)+, can take forever' : 'send fewer blocks or shorter words'}`, 'time_limit');
  const tooLarge = (error) => bad(`the words or pattern to find are too large (${error.message}); send shorter ones`, 'too_large');
  // A type alone matches nothing, so it lists every block of that type with no limit.
  return result(has('text') || has('regex') ? withinTime(MATCH_TIME_MS, work, timeout, tooLarge) : work(), false, 'find');
}
