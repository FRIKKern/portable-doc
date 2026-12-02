// SPDX-License-Identifier: Apache-2.0
// The replace tool: a word or phrase rewritten across a doc, as portable-doc replace --json lists and --write writes it.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { changes, patternOf, places, rewrite } from '../cli/commands/replace.js';
import { compileRegex } from '../cli/commands/find.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const FLAGS = ['ignore_case', 'word', 'regex'];

export const replaceTool = (DOC, annotations) => ({
  name: 'replace',
  annotations,
  description:
    'Rewrite a word or phrase across a PortableDoc, for a renamed product or term, as portable-doc replace --write does, on a copy. ' +
    'old is found only where a reader sees words: each inline text leaf\'s value and the text, title, caption, alt and label of blocks, nested ones too; ids, types, addresses and code are left alone. ' +
    'ignore_case matches whatever the case; word matches only a whole word; regex reads old as a JavaScript regular expression (u flag) and new as its replacement, with $1 and $<name> for its groups (word and regex not both). ' +
    'type changes words only in blocks of that type (an alias such as h2 means its type), nested ones too. ' +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one changes row per match, the rows portable-doc replace --json lists without their file, path the block\'s JSON pointer; ' +
    'count the matches changed; split the matches across neighbouring text leaves (such as bold then plain), which are not changed. ' +
    'An empty old, a regex that does not compile or matches empty text, word with regex, or an unknown type is InvalidParams. ' +
    'A rewrite that would leave a valid doc invalid is a tool error with the validator errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'the words to find, such as Github, or a pattern with regex' },
      new: { type: 'string', description: 'the words to put in their place, such as GitHub; with regex, $1 puts in a group' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word, as portable-doc replace --word' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a regular expression and new as its replacement, as portable-doc replace --regex' },
      type: { type: 'string', description: 'change words only in blocks of this type or alias, such as heading or h2, as portable-doc replace --type' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
});

/** The replace reply for `args` with a checked doc: { ok, value }, value { doc, changes, count, split } or the refusal. */
export function replaceReply(args) {
  if (typeof args.old !== 'string' || args.old === '') throw bad('old must be non-empty words');
  if (typeof args.new !== 'string') throw bad('new must be a string');
  for (const k of FLAGS) if (Object.hasOwn(args, k) && typeof args[k] !== 'boolean') throw bad(`${k} must be true or false`);
  const regex = args.regex === true;
  if (regex && args.word === true) throw bad('word cannot go with regex: write \\b in the pattern');
  if (regex) {
    try {
      compileRegex(args.old);
    } catch (error) {
      throw bad(error.message.replace(/^--regex/, 'regex'));
    }
  }
  if (Object.hasOwn(args, 'type')) {
    if (typeof args.type !== 'string') throw bad('type must be a block type or alias');
    const { blocks, aliases } = listTypes();
    const known = [...blocks, ...aliases].map((t) => t.type);
    if (!known.includes(args.type)) {
      const near = closest(args.type, known);
      throw bad(`unknown block type ${JSON.stringify(args.type)}${near === undefined ? '; call blocks for the list' : `; Did you mean ${near}?`}`);
    }
  }
  const pattern = patternOf(args.old, { ignoreCase: args.ignore_case === true, word: args.word === true, regex });
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, args.new, regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, regex));
  if (rows.length && validate(args.doc).ok) {
    const checked = validate(doc);
    if (!checked.ok) return { ok: false, value: { error: 'the rewritten doc would not validate, so nothing was changed', errors: checked.errors } };
  }
  return { ok: true, value: { doc, changes: rows, count: rows.length, split: seen.split } };
}
