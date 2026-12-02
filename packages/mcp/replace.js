// SPDX-License-Identifier: Apache-2.0
// The replace tool: a word or phrase rewritten across a doc's text, as portable-doc replace --json lists and writes it.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { changes, patternFor, places, rewrite, unknownType } from '../cli/commands/replace.js';
import { compileRegex } from '../cli/commands/find.js';
import { UsageError } from '../cli/shared.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const FLAGS = ['ignore_case', 'word', 'regex'];

export const replaceTool = (DOC, annotations) => ({
  name: 'replace',
  annotations,
  description:
    'Rewrite a word or phrase across the text of a PortableDoc, for a renamed product or term, as portable-doc replace --write does, on a copy. ' +
    'old is found in the words a reader sees: each inline text leaf\'s value and the text, title, caption, alt and label of blocks, nested ones too; ids, types, addresses and code marks are left alone. ' +
    'Gives { doc, changes: [{ path, before, after }], count, split }: one changes row per match, the rows portable-doc replace --json lists without their file, path the block\'s JSON pointer and before and after the text around it; count the matches changed; ' +
    'split the matches found only across neighbouring text leaves (such as bold then plain), which are not changed. Nothing found gives changes: [] and the doc as sent. ' +
    'ignore_case matches whatever the case, word only a whole word, regex reads old as a JavaScript regular expression and new as its replacement ($1, $<name>); word and regex do not go together. ' +
    'type changes words only in blocks of that type (an alias such as h2 means its type), nested ones too. ' +
    'An empty old, a regex that does not compile or matches empty text, word with regex, or an unknown type is InvalidParams. A doc the rewrite would leave invalid is a tool error with the validator\'s errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'the words to find, such as Github; with regex, a pattern' },
      new: { type: 'string', description: 'the words to put in their place, such as GitHub; with regex, $1, $2 and $<name> put in its groups' },
      ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'true matches old only as a whole word, no letter, digit or _ next to it, as --word' },
      regex: { type: 'boolean', default: false, description: 'true reads old as a regular expression (u flag) and new as its replacement, as --regex' },
      type: { type: 'string', description: 'change words only in blocks of this type or alias, such as heading or h2, nested ones too, as --type' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
});

/** The replace reply for checked `args`: { ok, value }, value { doc, changes, count, split } or the validator's errors. */
export function replaceReply(args) {
  const { old: from, new: to } = args;
  if (typeof from !== 'string' || from === '') throw bad('old must be non-empty words');
  if (typeof to !== 'string') throw bad('new must be a string');
  if (from === to) throw bad('old and new are the same');
  for (const key of FLAGS) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const opts = { ignoreCase: args.ignore_case === true, word: args.word === true, regex: args.regex === true };
  if (opts.word && opts.regex) throw bad('word cannot go with regex: write \\b in the pattern');
  if (opts.regex) {
    try {
      compileRegex(from);
    } catch (error) {
      if (error instanceof UsageError) throw bad(`regex: ${error.message.replace(/^--regex:? /, '')}`);
      throw error;
    }
  }
  const type = Object.hasOwn(args, 'type') ? args.type : undefined;
  if (type !== undefined && typeof type !== 'string') throw bad('type must be a block type, such as heading');
  const unknown = type === undefined ? undefined : unknownType(type);
  if (unknown) throw bad(`${unknown.message}${unknown.near === undefined ? '; the blocks tool lists them' : `; did you mean ${unknown.near}?`}`);
  const pattern = patternFor(from, opts);
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, type);
  // Each row is read before any place is rewritten, as portable-doc replace --json lists them.
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, to, opts.regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, to, opts.regex));
  // As portable-doc toc: a rewritten doc that would not validate is not given.
  const checked = rows.length ? validate(doc) : { ok: true };
  if (!checked.ok) {
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: 'the doc with these words replaced does not validate; explain turns the errors into words', errors: checked.errors, ...more } };
  }
  return { ok: true, value: { doc, changes: rows, count: rows.length, split: seen.split } };
}
