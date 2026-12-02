// SPDX-License-Identifier: Apache-2.0
// The set_doc tool: change a doc's own title and meta keys, as portable-doc set --doc does.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { setDoc } from '../cli/set-doc.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_KEYS = 100;

export const setDocTool = (DOC, annotations) => ({
  name: 'set_doc',
  annotations,
  description:
    "Set or remove keys on a PortableDoc itself, not a block, as portable-doc set --doc does: title, and meta.<key> such as meta.lang or meta.summary (meta is made when missing). " +
    'set is an object of key to value, such as { "title": "Install guide", "meta.lang": "nb" }; unset a list of keys to remove, such as ["meta.summary"]. ' +
    'Gives { doc, changed }: doc with the keys set and removed, blocks untouched, and changed the keys whose value differs, in the order given. ' +
    "A title that is not a string, blocks, a dotted key other than meta.<key>, a meta that is not an object, a bare blocks array, or a key in both set and unset is InvalidParams; a doc that would no longer validate is a tool error with the validator's errors. The doc sent is not changed.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      set: { type: 'object', description: 'key to value: title, or meta.<key> with any JSON value' },
      unset: { type: 'array', items: { type: 'string' }, description: 'keys to remove: title, or meta.<key>' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

/** The value at `key` (title or meta.<key>) on `doc`, or undefined. */
const at = (doc, key) => {
  if (!key.startsWith('meta.')) return Object.hasOwn(doc, key) ? doc[key] : undefined;
  const field = key.slice(5);
  return isMap(doc.meta) && Object.hasOwn(doc.meta, field) ? doc.meta[field] : undefined;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The set_doc reply for `args` with a checked doc: { ok, value }. */
export function setDocReply(args) {
  const set = Object.hasOwn(args, 'set') ? args.set : {};
  const unset = Object.hasOwn(args, 'unset') ? args.unset : [];
  if (!isMap(set)) throw bad('set must be an object of key to value, such as { "meta.lang": "nb" }');
  if (!Array.isArray(unset) || unset.some((k) => typeof k !== 'string' || k === '')) throw bad('unset must be a list of keys, such as ["meta.summary"]');
  const changes = [...Object.entries(set).map(([key, value]) => ({ key, value })), ...unset.map((key) => ({ key, value: undefined }))];
  if (changes.length === 0) throw bad('give set or unset with at least one key');
  if (changes.length > MAX_KEYS) throw bad(`set and unset hold more than ${MAX_KEYS} keys`);
  const both = unset.find((k) => Object.hasOwn(set, k));
  if (both !== undefined) throw bad(`${JSON.stringify(both)} is in both set and unset; give it once`);
  if (Object.hasOwn(set, 'title') && typeof set.title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(set.title)?.slice(0, 40)}`);
  if (Array.isArray(args.doc)) throw bad(setDoc(args.doc, changes).error);
  const doc = structuredClone(args.doc);
  const made = setDoc(doc, changes);
  if (made.error) throw bad(made.error);
  const checked = validate(doc);
  if (!checked.ok) {
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: 'not changed, the doc would not validate; explain turns the errors into words', errors: checked.errors, ...more } };
  }
  const changed = changes.map((c) => c.key).filter((key) => !same(at(args.doc, key), at(doc, key)));
  return { ok: true, value: { doc, changed } };
}
