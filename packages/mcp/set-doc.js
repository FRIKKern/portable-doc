// SPDX-License-Identifier: Apache-2.0
// The set_doc tool: set or remove a doc's own title and meta keys, as portable-doc set --doc does, on a copy.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { setDoc } from '../cli/set-doc.js';
import { clip } from './section.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const quoted = (s) => JSON.stringify(clip(s));

export const setDocTool = (DOC, annotations) => ({
  name: 'set_doc',
  annotations,
  description:
    "Set or remove keys on a PortableDoc itself, not on a block, as portable-doc set --doc does: title, and meta.<key> for any key (meta is made when missing), so an agent sets a doc's language or summary without rewriting it. " +
    'set maps each key to its value ({ "title": "Install guide", "meta.lang": "nb" }), unset lists keys to remove (["meta.summary"]). ' +
    'Gives { doc, changed }: doc the doc with the keys set, changed the keys whose value changed, in the order given, set before unset. The doc sent is not changed. ' +
    'blocks, a dotted key other than meta.<key>, a meta that is not an object, a bare blocks array, a title that is not a string, a key both set and unset, or no key at all is InvalidParams; a doc that would not validate is a tool error with the validator\'s errors.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      set: { type: 'object', description: 'each key (title or meta.<key>) to its value, as portable-doc set --doc key=value' },
      unset: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'keys to remove, as portable-doc set --doc key=' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
});

// The value at a doc key (title, meta.lang), or undefined; only own fields, as JSON.parse makes them.
function valueAt(doc, key) {
  if (!key.startsWith('meta.')) return Object.hasOwn(doc, key) ? doc[key] : undefined;
  const meta = Object.hasOwn(doc, 'meta') ? doc.meta : undefined;
  const field = key.slice('meta.'.length);
  return isMap(meta) && Object.hasOwn(meta, field) ? meta[field] : undefined;
}

/** The set_doc reply for `args`: { ok: true, value: { doc, changed } }, { ok: false, value: { error, errors } } when it would not validate, or InvalidParams. */
export function setDocReply(args) {
  const set = Object.hasOwn(args, 'set') ? args.set : {};
  const unset = Object.hasOwn(args, 'unset') ? args.unset : [];
  if (!isMap(set)) throw bad('set must be an object of keys and values, such as { "meta.lang": "nb" }');
  if (!Array.isArray(unset) || unset.some((key) => typeof key !== 'string' || key === '')) throw bad('unset must be an array of keys, such as ["meta.summary"]');
  const both = unset.find((key) => Object.hasOwn(set, key));
  if (both !== undefined) throw bad(`${quoted(both)} is both set and unset; give it once`);
  const changes = [...Object.keys(set).map((key) => ({ key, value: set[key] })), ...unset.map((key) => ({ key, value: undefined }))];
  if (changes.length === 0) throw bad('give at least one key in set or unset');
  if (Object.hasOwn(set, 'title') && typeof set.title !== 'string') throw bad(`title must be a string, got ${clip(JSON.stringify(set.title))}`);
  const doc = structuredClone(args.doc);
  const done = setDoc(doc, changes);
  if (done.error) throw bad(done.error);
  const checked = validate(doc);
  if (!checked.ok) return { ok: false, value: { error: 'not changed, the doc would not validate', errors: checked.errors } };
  const changed = changes.map((c) => c.key).filter((key) => JSON.stringify(valueAt(args.doc, key)) !== JSON.stringify(valueAt(doc, key)));
  return { ok: true, value: { doc, changed } };
}
