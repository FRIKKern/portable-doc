// SPDX-License-Identifier: Apache-2.0
// The replace MCP tool. tools.js lists this file as the tool replace, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { changes, patternOf, places, rewrite } from '../../cli/commands/replace.js';
import { listTypes } from '../../cli/commands/types.js';
import { closest } from '../../cli/shared.js';
import { clip } from '../../cli/doc-section.js';
import { MATCH_TIME_MS, MAX_PATTERN, withinTime } from '../time-limit.js';
import { DOC, LOCAL, MAX_REPLY_BYTES, bad, checkDoc, result } from '../tool-kit.js';

export const order = 340;
export const help = 'rewrite a word or phrase in the text of a doc, leaving ids and addresses alone';
export const flow = 'packages/cli/commands/replace.js places + rewrite on a copy ─► { doc, changes: [{ path, before, after }], count, split }';
export const readme =
  '| `replace` | `doc`, `old`, `new`, optional `ignore_case`, `word` or `regex` (not both), `type` | `{ doc, changes: [{ path, before, after }], count, split }`, as `portable-doc replace --write` rewrites a file and `--json` lists it, on a copy: `old` is found in the words a reader sees (each inline text leaf\'s value and the `text`, `title`, `caption`, `alt` and `label` of blocks, nested ones too) and becomes `new`; ids, types, addresses and code marks are left alone; `changes` has one row per match, `path` the block\'s JSON pointer, `before` and `after` the text around it; `count` the matches changed, `split` the ones split across marks, not changed; `word` matches whole words only, `regex` reads `old` as a JavaScript regular expression and `new` as its replacement (`$1`, `$<name>`), `type` (a block type or alias) changes only blocks of that type; an empty `old`, a bad pattern, `word` with `regex`, an unknown type (naming the closest), a rewrite after which a doc that validated would not, an `old` over 4096 characters, matching that runs past 500 ms (a `regex` such as `(a+)+$` that backtracks without end is stopped, so later calls still answer) or changes too big for one reply is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Rewrite a word or phrase across a PortableDoc in one call, for a renamed product or term, as portable-doc replace --write does, on a copy. ' +
    "old is found in the words a reader sees: each inline text leaf's value and the text, title, caption, alt and label of blocks, nested ones too; ids, types, addresses and code marks are left alone. " +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one change per match, the rows portable-doc replace --json lists without their file, path the JSON pointer of the block; count the matches changed; split the matches that only appear across neighbouring text leaves (such as bold and plain), which are not changed. ' +
    'ignore_case matches whatever the case; word matches whole words only; regex reads old as a JavaScript regular expression (u flag) and new as its replacement, with $1 and $<name>; type changes only blocks of that type (an alias such as h2 means its type). ' +
    'InvalidParams: an empty old, old equal to new, a pattern that does not compile or matches empty text, word with regex, an unknown type, a rewrite after which a doc that validated would not, an old over 4096 characters, matching that runs past 500 ms (such as the regex (a+)+$, which backtracks without end; it is stopped), and changes too big for one reply. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'The words to replace, such as Github; with regex, a JavaScript regular expression' },
      new: { type: 'string', description: 'The words to put in, such as GitHub; with regex, the replacement, $1 and $<name> for its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word: no letter, digit or _ next to it; not with regex' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a regular expression and new as its replacement; not with word' },
      type: { type: 'string', minLength: 1, description: 'Change words only in blocks of this type, such as heading, nested ones too' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
};

const MAX_ERRORS = 5;

// A type portable-doc replace --type takes: a block type or alias, else the closest one named.
function checkType(type) {
  if (typeof type !== 'string' || type === '') throw bad('type must be a block type, such as heading');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(type))}; ${near === undefined ? 'the blocks tool lists them' : `Did you mean ${JSON.stringify(near)}?`}`, 'unknown_name');
}

// old as a regular expression, refused as portable-doc replace --regex refuses it.
function checkRegex(source) {
  let pattern;
  try {
    pattern = new RegExp(source, 'u');
  } catch (error) {
    throw bad(`regex: old ${JSON.stringify(clip(source))} is not a regular expression: ${error.message}`);
  }
  if (pattern.test('')) throw bad(`regex: old ${JSON.stringify(clip(source))} matches empty text, so it would match everywhere`);
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (typeof args.old !== 'string' || args.old === '') throw bad('old must be the words to replace, not empty');
  if (typeof args.new !== 'string') throw bad('new must be a string, the words to put in');
  if (args.old === args.new) throw bad('old and new are the same');
  for (const key of ['ignore_case', 'word', 'regex']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const regex = args.regex === true;
  if (regex && args.word === true) throw bad('word cannot go with regex; write \\b in the pattern');
  // A pattern is compiled before the clock can stop it, so its length is capped first.
  if (args.old.length > MAX_PATTERN) throw bad(`old is ${args.old.length} characters; at most ${MAX_PATTERN} are matched`);
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const doc = structuredClone(args.doc);
  const work = () => {
    if (regex) checkRegex(args.old);
    const pattern = patternOf(args.old, { regex, word: args.word === true, ignoreCase: args.ignore_case === true });
    const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
    // The changes are built only while they could still fit in one reply; past that the reply would be refused anyway.
    // The refusal names what was counted when they stopped: at least that many bytes, since a character is one or more.
    const budget = { chars: MAX_REPLY_BYTES, over: false };
    const rows = [];
    for (const p of seen.out) {
      for (const c of changes(p.text, pattern, args.new, regex, budget)) rows.push({ path: p.path, ...c });
      if (budget.over) throw bad(`not replaced: the changes alone would be at least ${MAX_REPLY_BYTES - budget.chars} bytes, over the ${MAX_REPLY_BYTES} bytes one reply may carry; send fewer blocks or match less`, 'too_large');
    }
    for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, regex));
    return { seen, rows };
  };
  // Matching runs under a hard time limit, words too: the server answers one call at a time, a pattern may backtrack
  // without end, such as (a+)+$, and even plain words with ignore_case cost the text's length times theirs.
  const timeout = () =>
    bad(`matching old ${JSON.stringify(clip(args.old))} took longer than ${MATCH_TIME_MS} ms, so it was stopped; ${regex ? 'a pattern with a repeat inside a repeat, such as (a+)+, can take forever' : 'send fewer blocks or shorter words'}`, 'time_limit');
  const tooLarge = (error) => bad(`not replaced: the match or the text it makes is too large (${error.message}); send fewer blocks, or a shorter old or new`, 'too_large');
  const { seen, rows } = withinTime(MATCH_TIME_MS, work, timeout, tooLarge);
  // A doc that validated and would not after the rewrite is refused; one that did not validate is the sender's to fix.
  const check = rows.length ? validate(doc) : { ok: true };
  if (!check.ok && validate(args.doc).ok) {
    const listed = check.errors.slice(0, MAX_ERRORS).map((e) => `${e.code} at ${e.path || '(root)'}: ${e.message}`);
    const more = check.errors.length > MAX_ERRORS ? `; ${check.errors.length - MAX_ERRORS} more` : '';
    throw bad(`not replaced, the doc would not validate: ${listed.join('; ')}${more}`);
  }
  return result({ doc, changes: rows, count: rows.length, split: seen.split }, false, 'replace');
}
