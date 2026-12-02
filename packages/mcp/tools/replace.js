// SPDX-License-Identifier: Apache-2.0
// The replace MCP tool. tools.js lists this file as the tool replace, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { changes, patternFor, places, rewrite } from '../../cli/commands/replace.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 205;
export const help = 'rewrite a word or phrase in the text of a doc, leaving ids and addresses alone';
export const flow = 'packages/cli/commands/replace.js places() on a copy ─► { doc, changes: [{ path, before, after }], count, split }';
export const readme = '| `replace` | `doc`, `old`, `new`, optional `ignore_case`, `word` or `regex` (not both), `type` | `{ doc, changes: [{ path, before, after }], count, split }`, as `portable-doc replace --write` rewrites a file and `--json` lists it, on a copy: `old` becomes `new` in each inline text leaf\'s value and the `text`, `title`, `caption`, `alt` and `label` of blocks, nested ones too; ids, types, addresses and code marks are left alone; `changes` lists each match, `path` the block\'s JSON pointer, `before` and `after` the text around it; `split` counts matches across neighbouring text leaves, which are not changed; `regex: true` reads `old` as a JavaScript regular expression and `new` as its replacement (`$1`, `$<name>`); `type` (a block type or alias) changes only blocks of that type; a bad regex, an empty `old`, `word` with `regex` or an unknown type is `InvalidParams`, and so is a doc the rewrite would leave invalid |';

export const schema = {
  annotations: LOCAL,
  description:
    'Rewrite a word or phrase across a PortableDoc in one call, for a renamed product or term, as portable-doc replace --write does, on a copy. ' +
    "old becomes new in each inline text leaf's value and the text, title, caption, alt and label of blocks, nested ones too; ids, types, addresses (link hrefs) and code marks are left alone. " +
    "Gives { doc, changes: [{ path, before, after }], count, split }, changes the rows portable-doc replace --json lists without their file: path the block's JSON pointer, before and after the text around each match. " +
    'count is the number of matches changed; split counts matches that only appear across neighbouring text leaves (bold then plain), which are not changed. Nothing found gives changes: [] and the doc as sent. ' +
    'ignore_case matches old whatever its case; word matches it only as a whole word; regex: true reads old as a JavaScript regular expression (u flag) and new as its replacement, with $1 and $<name>; type changes only blocks of that type, nested ones too. ' +
    'A bad regex, an empty old, word with regex, or an unknown type is InvalidParams; so is a doc that would not validate after the rewrite, with the validator errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'The words to replace, such as Github; with regex, a JavaScript regular expression' },
      new: { type: 'string', description: 'The words to put in their place, such as GitHub; with regex, $1 and $<name> put in its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word: no letter, digit or _ next to it; not with regex' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a JavaScript regular expression and new as its replacement; not with word' },
      type: { type: 'string', minLength: 1, description: 'Only blocks of this type (an alias such as h2 means its type), nested ones too, such as heading' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
};

// A type portable-doc replace --type takes: a block type or alias, else the closest one named.
function checkType(type) {
  if (typeof type !== 'string' || type === '') throw bad('type must be a block type, such as heading');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(type))}; ${near === undefined ? 'the blocks tool lists them' : `Did you mean ${JSON.stringify(near)}?`}`);
}

// The pattern for checked args, a regex refused as portable-doc replace --regex refuses it.
function patternOf(args) {
  const flags = { regex: args.regex === true, word: args.word === true, ignoreCase: args.ignore_case === true };
  let pattern;
  try {
    pattern = patternFor(args.old, flags);
  } catch (error) {
    throw bad(`regex: ${error.message}`);
  }
  if (flags.regex && new RegExp(pattern.source, pattern.flags.replace('g', '')).test('')) throw bad(`regex ${JSON.stringify(clip(args.old))} matches empty text; give a pattern that needs at least one character`);
  return pattern;
}

/** The replace reply for `args`: { doc, changes: [{ path, before, after }], count, split }. */
export function replaceReply(args) {
  if (typeof args.old !== 'string' || args.old === '') throw bad('old must be the words to replace, not empty');
  if (typeof args.new !== 'string') throw bad('new must be a string, the words to put in their place');
  for (const key of ['ignore_case', 'word', 'regex']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  if (args.word && args.regex) throw bad('word cannot go with regex; write \\b in the pattern');
  if (args.old === args.new) throw bad('old and new are the same');
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const pattern = patternOf(args);
  const regex = args.regex === true;
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, args.new, regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, regex));
  if (rows.length) {
    const checked = validate(doc);
    if (!checked.ok) {
      const errors = checked.errors.slice(0, 5).map((e) => `${e.code} at ${e.path || '(root)'}: ${e.message}`);
      const more = checked.errors.length > 5 ? `; and ${checked.errors.length - 5} more` : '';
      throw bad(`not replaced, the doc would not validate: ${errors.join('; ')}${more}`);
    }
  }
  return { doc: rows.length ? doc : args.doc, changes: rows, count: rows.length, split: seen.split };
}

export const handler = (args, size) => (checkDoc(args.doc, size), result(replaceReply(args), false, 'replace'));
