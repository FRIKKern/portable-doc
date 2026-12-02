// The replace tool: rename a word or phrase across one doc's text, as portable-doc replace --json does, in one call.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { compileRegex } from '../cli/commands/find.js';
import { changes, places, replacePattern, rewrite } from '../cli/commands/replace.js';
import { listTypes } from '../cli/commands/types.js';
import { closest } from '../cli/shared.js';

const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
const FLAGS = ['ignore_case', 'word', 'regex'];

export const REPLACE_TOOL = {
  name: 'replace',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    'Rename a word or phrase across a whole PortableDoc in one call, as portable-doc replace --json does, in place of a set-text op per block. ' +
    'old is found only where a reader sees words: each inline text leaf and the text, title, caption, alt and label of blocks, nested blocks too; ids, types, link addresses, code and settings are left alone. ' +
    'Gives { doc, changes: [{ path, before, after }], count, split }: doc a copy with each match rewritten, one changes row per match (path the JSON pointer of its block, before and after the text around it), count the matches changed, ' +
    'split the matches found only across neighbouring text leaves (a phrase half bold, half plain), which are not changed. ' +
    'ignore_case matches any case; word matches only a whole word; regex reads old as a JavaScript regular expression and new as its replacement, with $1 and $<name> for its groups (not with word). ' +
    'type changes words only in blocks of that type (an alias such as h2 means its type), nested ones too. ' +
    'An empty old, a regex that does not compile or matches empty text, word with regex, or an unknown type is InvalidParams naming it; a rewrite whose doc would no longer validate is InvalidParams with the errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      old: { type: 'string', minLength: 1, description: 'the words to find, or with regex the pattern' },
      new: { type: 'string', description: 'the words to put in their place, or with regex the replacement ($1, $<name>)' },
      ignore_case: { type: 'boolean', default: false, description: 'match old whatever its case, as portable-doc replace --ignore-case' },
      word: { type: 'boolean', default: false, description: 'match old only as a whole word, as portable-doc replace --word' },
      regex: { type: 'boolean', default: false, description: 'read old as a regular expression and new as its replacement, as portable-doc replace --regex' },
      type: { type: 'string', description: 'change words only in blocks of this type or alias, as portable-doc replace --type' },
    },
    required: ['doc', 'old', 'new'],
    additionalProperties: false,
  },
};

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const shown = (v) => JSON.stringify(v)?.slice(0, 60);

function checkType(type) {
  if (typeof type !== 'string') throw bad('type must be a block type such as heading');
  const { blocks, aliases } = listTypes();
  const known = [...blocks, ...aliases].map((t) => t.type);
  if (known.includes(type)) return;
  const near = closest(type, known);
  throw bad(`type ${shown(type)} is not a block type; ${near === undefined ? 'call blocks for the list' : `did you mean ${near}?`}`);
}

/** The replace reply for args already checked to hold a doc. */
export function replace(args) {
  if (typeof args.old !== 'string') throw bad('old must be a string');
  if (args.old === '') throw bad('old cannot be empty');
  if (typeof args.new !== 'string') throw bad('new must be a string');
  for (const k of FLAGS) if (Object.hasOwn(args, k) && typeof args[k] !== 'boolean') throw bad(`${k} must be true or false`);
  const opts = { ignoreCase: args.ignore_case === true, word: args.word === true, regex: args.regex === true };
  if (opts.word && opts.regex) throw bad('word cannot go with regex: write \\b in the pattern');
  if (opts.regex) {
    try {
      compileRegex(args.old);
    } catch (error) {
      const msg = error.message;
      throw bad(msg.startsWith('--regex: ') ? `regex ${shown(args.old)} does not compile: ${msg.slice('--regex: '.length)}` : `regex ${shown(args.old)} matches empty text, so every place would match`);
    }
  }
  if (Object.hasOwn(args, 'type')) checkType(args.type);
  const pattern = replacePattern(args.old, opts);
  const doc = structuredClone(args.doc);
  const seen = places(Array.isArray(doc) ? doc : doc.blocks, pattern, args.type);
  const rows = seen.out.flatMap((p) => changes(p.text, pattern, args.new, opts.regex).map((c) => ({ path: p.path, ...c })));
  for (const p of seen.out) p.set(rewrite(p.text, pattern, args.new, opts.regex));
  if (rows.length && validate(args.doc).ok) {
    const checked = validate(doc);
    if (!checked.ok) throw bad(`the rewritten doc does not validate: ${checked.errors.slice(0, 3).map((e) => `${e.code} at ${e.path}`).join('; ')}`);
  }
  return { doc, changes: rows, count: rows.length, split: seen.split };
}
