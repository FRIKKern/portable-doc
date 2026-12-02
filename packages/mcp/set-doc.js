// SPDX-License-Identifier: Apache-2.0
// The set_doc tool: set or remove a doc's own keys, its title and meta.<key>, as portable-doc set --doc does.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { setDoc } from '../cli/set-doc.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const shown = (v) => JSON.stringify(v)?.slice(0, 100);

export const setDocTool = (DOC, annotations) => ({
  name: 'set_doc',
  annotations,
  description:
    "Set or remove keys on a PortableDoc itself, not on a block, as portable-doc set --doc does: its title, or meta.<key> such as meta.lang or meta.summary (meta is made when missing). " +
    'set maps each key to its new value, such as { "title": "Install guide", "meta.lang": "nb" }; unset lists the keys to remove, such as ["meta.summary"]. ' +
    'Gives { doc, changed }: doc the changed copy, every block and id kept, and changed the keys whose value changed, in the order given (a key set to the value it holds, or unset where it is missing, is left out). ' +
    'A title that is not a string, blocks, a dotted key other than meta.<key>, a meta that is not an object, a key both set and unset, or a bare blocks array (it has no keys) is InvalidParams; ' +
    "a doc that would not validate is a tool error with the validator's errors. The doc sent is not changed.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      set: { type: 'object', description: 'Each key and its new value: title, or meta.<key> such as meta.lang' },
      unset: { type: 'array', items: { type: 'string' }, description: 'The keys to remove, such as meta.summary' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

// The value `key` holds in `doc` as [value], or null when it holds none.
function held(doc, key) {
  if (!key.startsWith('meta.')) return Object.hasOwn(doc, key) ? [doc[key]] : null;
  const field = key.slice('meta.'.length);
  return isMap(doc.meta) && Object.hasOwn(doc.meta, field) ? [doc.meta[field]] : null;
}

const same = (a, b) => (a === null || b === null ? a === b : JSON.stringify(a[0]) === JSON.stringify(b[0]));

/** The set_doc reply for checked `args`: { ok, value }, value { doc, changed } or the validator's errors. */
export function setDocReply(args) {
  const set = Object.hasOwn(args, 'set') ? args.set : {};
  const unset = Object.hasOwn(args, 'unset') ? args.unset : [];
  if (!isMap(set)) throw bad('set must be an object of keys and their values, such as { "meta.lang": "nb" }');
  if (!Array.isArray(unset) || unset.some((key) => typeof key !== 'string')) throw bad('unset must be a list of keys, such as ["meta.summary"]');
  const keys = [...new Set([...Object.keys(set), ...unset])];
  if (keys.length === 0) throw bad('give at least one key in set or unset');
  if (keys.includes('')) throw bad('a key cannot be empty; give one such as title, or meta.<key>');
  if (keys.includes('blocks')) throw bad('set_doc cannot set blocks; change blocks with apply_ops');
  const twice = unset.find((key) => Object.hasOwn(set, key));
  if (twice !== undefined) throw bad(`${shown(twice)} is both set and unset; give it once`);
  if (Object.hasOwn(set, 'title') && typeof set.title !== 'string') throw bad(`title must be a string, got ${shown(set.title)}`);
  const doc = structuredClone(args.doc);
  const changes = [...Object.entries(set).map(([key, value]) => ({ key, value })), ...unset.map((key) => ({ key, value: undefined }))];
  const done = setDoc(doc, changes);
  if (done.error) throw bad(done.error);
  // As portable-doc set --doc: a changed doc that would not validate is not given.
  const checked = validate(doc);
  if (!checked.ok) {
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: 'the doc with these keys does not validate; explain turns the errors into words', errors: checked.errors, ...more } };
  }
  return { ok: true, value: { doc, changed: keys.filter((key) => !same(held(args.doc, key), held(doc, key))) } };
}
