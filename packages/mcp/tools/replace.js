// SPDX-License-Identifier: Apache-2.0
// The replace MCP tool. tools.js lists this file as the tool replace, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { changes, patternOf, places, rewrite } from '../../cli/commands/replace.js';
import { compileRegex } from '../../cli/commands/find.js';
import { listTypes } from '../../cli/commands/types.js';
import { UsageError, closest } from '../../cli/shared.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 290;
export const help = 'rewrite a word or phrase in the text of a doc, leaving ids and addresses alone';
export const flow = 'packages/cli/commands/replace.js places() on a copy ─► { doc, changes: [{ path, before, after }], count, split }';
export const readme = '| `replace` | `doc`, `old`, `new`, optional `ignore_case`, `word` or `regex` (not both), `type` (a block type or alias) | `{ doc, changes: [{ path, before, after }], count, split }`, as `portable-doc replace --write` rewrites a file and `--json` lists it, on a copy: `old` becomes `new` in each inline text leaf\'s value and the `text`, `title`, `caption`, `alt` and `label` of blocks, nested ones too, ids, types, addresses and code marks untouched; `changes` has one row per match, `path` the block\'s JSON pointer, `before` and `after` the text around it; `count` the matches changed, `split` those across neighbouring text leaves (such as bold and plain), not changed; `regex` reads `old` as a JavaScript regular expression and `new` as its replacement with `$1` and `$<name>`; a bad regex, an empty `old`, `word` with `regex`, an unknown `type` (the closest named) or a rewrite that would not validate is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Rewrite a word or phrase across a PortableDoc in one call, for a renamed product or term, as portable-doc replace --write does, on a copy. ' +
    "old becomes new in the words a reader sees: each inline text leaf's value and the text, title, caption, alt and label of blocks, nested ones too. Ids, types, addresses (link href, image src) and code marks are left alone; relink moves addresses. " +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one changes row per match, path the JSON pointer of the block, before and after the text around it, the rows portable-doc replace --json lists without their file; count the matches changed. ' +
    'A match is found within one text leaf: split counts those across neighbouring leaves (such as bold and plain), which are not changed. ' +
    'ignore_case matches old whatever its case; word only as a whole word; regex reads old as a JavaScript regular expression (u flag) and new as its replacement, with $1, $2 and $<name>; type changes words only in blocks of that type (or alias, such as h2), nested ones too. ' +
    'A regex that does not compile or matches empty text, word with regex, an unknown type, or a rewrite that would no longer validate is InvalidParams. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'The words to replace, such as Github; with regex, a JavaScript regular expression' },
      new: { type: 'string', description: 'The words to put in their place, such as GitHub; with regex, $1 and $<name> put in its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word: no letter, digit or _ next to it; not with regex' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a JavaScript regular expression and new as its replacement; not with word' },
      type: { type: 'string', minLength: 1, description: 'Change words only in blocks of this type, such as heading, or an alias such as h2; nested ones too' },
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

export function handler(args, size) {
  checkDoc(args.doc, size);
  const { old: from, new: to } = args;
  if (typeof from !== 'string' || from === '') throw bad('old must be the words to replace, not empty');
  if (typeof to !== 'string') throw bad('new must be a string');
  for (const key of ['ignore_case', 'word', 'regex']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  if (from === to) throw bad('old and new are the same');
  if (args.word && args.regex) throw bad('word cannot go with regex; write \\b in the pattern');
  if (args.regex) {
    try {
      compileRegex(from);
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      throw bad(error.message.replace(/^--regex/, 'regex'));
    }
  }
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const regex = args.regex === true;
  const pattern = patternOf(from, { regex, word: args.word === true, ignoreCase: args.ignore_case === true });
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, to, regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, to, regex));
  if (rows.length && validate(args.doc).ok) {
    const check = validate(doc);
    if (!check.ok) throw bad(`not changed, the doc would not validate: ${check.errors.map((e) => `${e.code} at ${e.path || '(root)'}: ${e.message}`).join('; ')}`);
  }
  return result({ doc, changes: rows, count: rows.length, split: seen.split }, false, 'replace');
}
