// SPDX-License-Identifier: Apache-2.0
// The replace tool: a word or phrase rewritten across the text of a doc, as portable-doc replace --json lists it and --write writes it.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { compileRegex } from '../cli/commands/find.js';
import { changes, patternOf, places, rewrite } from '../cli/commands/replace.js';
import { listTypes } from '../cli/commands/types.js';
import { UsageError, closest } from '../cli/shared.js';
import { clip } from './section.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const FLAGS = ['ignore_case', 'word', 'regex'];

export const replaceTool = (DOC, annotations) => ({
  name: 'replace',
  annotations,
  description:
    'Rewrite a word or phrase in the text of a PortableDoc, for a product or term renamed, as portable-doc replace --write does, on a copy. ' +
    "old is found where a reader sees words: each inline text leaf's value and the text, title, caption, alt and label of blocks, nested ones too; ids, types, link addresses, code and marks stay. " +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one changes row per match, the rows portable-doc replace --json lists without their file (path the JSON pointer of the block, before and after the text around it), count the matches changed, ' +
    'and split the matches found only across neighbouring text leaves (a phrase half bold), which are not changed. Nothing found gives changes: [] and the doc as sent. ' +
    'ignore_case matches any case; word only whole words; regex reads old as a JavaScript regular expression and new as its replacement with $1 and $<name>; type changes only blocks of that type or alias, nested ones too. ' +
    'An empty old, a regex that does not compile or matches empty text, word with regex, or an unknown type is InvalidParams. A rewrite that leaves a valid doc invalid is refused with the validator errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'the words to find, such as Github; with regex, a pattern' },
      new: { type: 'string', description: 'the words to put in, such as GitHub; with regex, $1 and $<name> put in its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word, as portable-doc replace --word; not with regex' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a regular expression, as portable-doc replace --regex; not with word' },
      type: { type: 'string', description: 'change words only in blocks of this type, or the type of this alias (h2), as portable-doc replace --type' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
});

/** Throw InvalidParams for an unknown block type, naming the closest one. */
function checkType(type) {
  if (typeof type !== 'string') throw bad('type must be a block type or alias, such as heading or h2');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(type))}; ${near === undefined ? 'call blocks with no argument for the list' : `Did you mean ${near}?`}`);
}

/** The replace reply for checked `args`: { ok: true, value: { doc, changes, count, split } }, or { ok: false, value: { error, errors } }. */
export function replaceReply(args) {
  const { old: from, new: to } = args;
  if (typeof from !== 'string' || from === '') throw bad('old must hold the words to find, not empty text');
  if (typeof to !== 'string') throw bad('new must be a string');
  for (const key of FLAGS) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const [ignoreCase, word, regex] = FLAGS.map((key) => args[key] === true);
  if (word && regex) throw bad('word cannot go with regex: write \\b in the pattern');
  if (from === to) throw bad('old and new are the same');
  if (regex) {
    // compileRegex refuses a pattern that does not compile or can match empty text, as replace --regex does.
    try {
      compileRegex(from);
    } catch (error) {
      if (error instanceof UsageError) throw bad(error.message.replace(/^--regex/, 'regex'));
      throw error;
    }
  }
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const pattern = patternOf(from, { regex, word, ignoreCase });
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, to, regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, to, regex));
  if (rows.length) {
    const checked = validate(doc);
    // Refused only when the rewrite broke it: a doc sent invalid is not the rewrite's doing.
    if (!checked.ok && validate(args.doc).ok) {
      const error = 'the rewritten doc does not validate, so it is not given; change new, or narrow the match with word or type';
      return { ok: false, value: { error, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) } };
    }
  }
  return { ok: true, value: { doc, changes: rows, count: rows.length, split: seen.split } };
}
