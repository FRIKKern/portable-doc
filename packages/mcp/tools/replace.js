// SPDX-License-Identifier: Apache-2.0
// The replace MCP tool. tools.js lists this file as the tool replace, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { changes, patternOf, places, rewrite } from '../../cli/commands/replace.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 205;
export const help = 'rewrite a word or phrase in the text of a doc, leaving ids and addresses alone';
export const flow = 'packages/cli/commands/replace.js places + rewrite on a copy ─► { doc, changes: [{ path, before, after }], count, split }';
export const readme = '| `replace` | `doc`, `old`, `new`, optional `ignore_case`, `word` or `regex` (not both), `type` (a block type or alias) | `{ doc, changes: [{ path, before, after }], count, split }`, as `portable-doc replace --write` rewrites a file and `--json` lists it, on a copy: each match of `old` in the words a reader sees (each inline text leaf\'s value and the `text`, `title`, `caption`, `alt` and `label` of blocks, nested ones too) becomes `new`, while ids, types, link addresses and inline code stay; `changes` has one row per match, `path` the block\'s JSON pointer and `before` and `after` the text around it; `split` counts matches across neighbouring text leaves (such as bold and plain), which are not changed; `regex: true` reads `old` as a JavaScript regular expression and `new` with `$1` and `$<name>`; an empty `old`, a bad or empty-matching regex, `word` with `regex`, or an unknown `type` (naming the closest) is `InvalidParams`; a doc that would no longer validate is a tool error with the validator\'s errors |';

export const schema = {
  annotations: LOCAL,
  description:
    'Rename a word or phrase across a PortableDoc in one call, as portable-doc replace --write does, on a copy. ' +
    'Each match of old in the words a reader sees (each inline text leaf\'s value and the text, title, caption, alt and label of blocks, nested ones too) becomes new; ids, types, link addresses and inline code are left alone. ' +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one change per match, path the JSON pointer of its block, before and after the text around it, as portable-doc replace --json lists them without their file; count the matches changed; split the matches across neighbouring text leaves (such as bold and plain), which are not changed. ' +
    'ignore_case matches any case; word matches old only as a whole word; regex: true reads old as a JavaScript regular expression and new as its replacement with $1, $2 and $<name>; type changes only blocks of that type (an alias such as h2 means its type), nested ones too. ' +
    'An empty old, a regex that does not compile or matches empty text, word with regex and an unknown type are InvalidParams. A doc that validated and would not after the rewrite is a tool error with the validator\'s errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'the words to replace, such as Github; with regex, a regular expression' },
      new: { type: 'string', description: 'the words to put in, such as GitHub; with regex, $1 and $<name> put in its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word: no letter, digit or _ next to it; not with regex' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a JavaScript regular expression (u flag) and new as its replacement; not with word' },
      type: { type: 'string', minLength: 1, description: 'change words only in blocks of this type, such as heading or h2, nested ones too' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
};

// A boolean argument: false unless given, and then true or false.
function flag(args, key) {
  if (!Object.hasOwn(args, key)) return false;
  if (typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  return args[key];
}

// A type portable-doc replace --type takes: a block type or alias, else the closest one named.
function checkType(type) {
  if (typeof type !== 'string' || type === '') throw bad('type must be a block type, such as heading');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(type))}; ${near === undefined ? 'the blocks tool lists them' : `Did you mean ${JSON.stringify(near)}?`}`);
}

// The pattern for checked arguments, refused as portable-doc replace refuses it.
function patternFor(old, opts) {
  if (opts.regex) {
    let probe;
    try {
      probe = new RegExp(old, 'u');
    } catch (error) {
      throw bad(`old is not a regular expression: ${error.message}`);
    }
    if (probe.test('')) throw bad(`old ${JSON.stringify(clip(old))} matches empty text, so it would match everywhere`);
  }
  return patternOf(old, opts);
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (typeof args.old !== 'string' || args.old === '') throw bad('old must be the words to replace, not empty');
  if (typeof args.new !== 'string') throw bad('new must be a string, such as GitHub');
  const opts = { ignoreCase: flag(args, 'ignore_case'), word: flag(args, 'word'), regex: flag(args, 'regex') };
  if (opts.word && opts.regex) throw bad('word cannot go with regex; write \\b in the pattern');
  if (args.old === args.new) throw bad('old and new are the same');
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const pattern = patternFor(args.old, opts);
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, args.new, opts.regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, opts.regex));
  if (rows.length) {
    const before = validate(args.doc);
    const after = validate(doc);
    if (before.ok && !after.ok) return result({ error: 'not changed: after the rewrite the doc would not validate', errors: after.errors }, true, 'replace');
  }
  return result({ doc, changes: rows, count: rows.length, split: seen.split }, false, 'replace');
}
