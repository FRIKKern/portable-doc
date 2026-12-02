// SPDX-License-Identifier: Apache-2.0
// The replace tool: rewrite a word or phrase in a doc's text, as portable-doc replace --json finds it, ids and addresses left alone.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { changes, patternOf, places, rewrite } from '../cli/commands/replace.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';
import { clip } from './section.js';

export const REPLACE_DESCRIPTION =
  'Rewrite a word or phrase across a PortableDoc in one call, as portable-doc replace --json finds it: in the words a reader sees, each inline text leaf and the text, title, caption, alt and label of blocks, nested blocks too. ' +
  'Ids, types, link addresses, code spans and other settings are left alone. ' +
  'Gives { doc, changes: [{ path, before, after }], count, split }: doc the rewritten copy (the doc sent is not changed), one changes row per match, path its block\'s JSON pointer and before and after the text around it; ' +
  'count the matches changed, split the matches that only appear across neighbouring text leaves (such as bold then plain), which are not changed. ' +
  'ignore_case matches any case; word only a whole word; regex reads old as a JavaScript regular expression and new as its replacement with $1 and $<name> (not with word). type changes words only in blocks of that type or alias, nested ones too. ' +
  'A rewritten doc the validator refuses is a tool error with its errors.';

export const REPLACE_ARGS = {
  old: { type: 'string', minLength: 1, description: 'the words to find, or with regex a regular expression' },
  new: { type: 'string', description: 'the words to put in their place, or with regex its replacement' },
  ignore_case: { type: 'boolean', default: false, description: 'true matches old whatever its case, as portable-doc replace --ignore-case' },
  word: { type: 'boolean', default: false, description: 'true matches old only as a whole word, as --word; not with regex' },
  regex: { type: 'boolean', default: false, description: 'true reads old as a regular expression (u flag), as --regex; not with word' },
  type: { type: 'string', description: 'change words only in blocks of this type or alias (such as heading or h2), nested ones too, as --type' },
};

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

function checkReplace(args) {
  if (typeof args.old !== 'string') throw bad('old must be a string');
  if (args.old === '') throw bad('old cannot be empty');
  if (typeof args.new !== 'string') throw bad('new must be a string');
  for (const k of ['ignore_case', 'word', 'regex']) if (Object.hasOwn(args, k) && typeof args[k] !== 'boolean') throw bad(`${k} must be true or false`);
  if (args.word === true && args.regex === true) throw bad('word cannot go with regex: write \\b in the pattern');
  if (args.regex === true) {
    let probe;
    try {
      probe = new RegExp(args.old, 'u');
    } catch (error) {
      throw bad(`old is not a regular expression: ${error.message}`);
    }
    if (probe.test('')) throw bad(`old ${JSON.stringify(clip(args.old))} matches empty text, so it would match everywhere`);
  }
  if (!Object.hasOwn(args, 'type')) return;
  if (typeof args.type !== 'string') throw bad('type must be a string');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(args.type)) return;
  const near = closest(args.type, known);
  throw bad(`unknown block type ${JSON.stringify(clip(args.type))}; ${near === undefined ? 'call blocks with no argument for the list' : `Did you mean ${near}?`}`);
}

/** The replace reply for checked args: { ok: true, value: { doc, changes, count, split } }, or { ok: false, value } when the rewritten doc does not validate. */
export function replaceReply(args) {
  checkReplace(args);
  const regex = args.regex === true;
  const pattern = patternOf(args.old, { regex, word: args.word === true, ignoreCase: args.ignore_case === true });
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, args.new, regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, regex));
  if (rows.length) {
    const checked = validate(doc);
    if (!checked.ok) {
      const n = checked.errors.length + (checked.more ?? 0);
      const more = checked.more ? { more: checked.more } : {};
      return { ok: false, value: { error: `the rewritten doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more } };
    }
  }
  return { ok: true, value: { doc, changes: rows, count: rows.length, split: seen.split } };
}
