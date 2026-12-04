// SPDX-License-Identifier: Apache-2.0
// The set_doc MCP tool. tools.js lists this file as the tool set_doc, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { setDoc } from '../../cli/set-doc.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';
import { clip } from '../../cli/doc-section.js';

export const order = 270;
export const help = "set or remove a doc's own title and meta keys";
export const flow = 'portable-doc set --doc ─► { doc, changed }';
export const readme = '| `set_doc` | `doc`, `set?` (an object of keys and values: `title`, `meta.<key>`), `unset?` (a list of keys) | `{ doc, changed }`, as `portable-doc set --doc` writes it: the doc with each key set or removed (meta is made when missing), blocks untouched, and `changed` the keys whose value changed, in the order given; `blocks`, a dotted key other than `meta.<key>`, a meta that is not an object, a bare blocks array, a title that is not a string or a change that would not validate is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "Set or remove keys on a PortableDoc itself, not on a block, as portable-doc set --doc does: title, or meta.<key> such as meta.lang or meta.summary (meta is made when missing), so an agent sets a doc's language or summary without rewriting it. " +
    'set is an object of keys and their JSON values, such as { "title": "Install guide", "meta.lang": "nb" }; unset is a list of keys to remove, such as ["meta.summary"]. Gives { doc, changed }: the doc with blocks untouched, and changed the keys whose value changed, set ones first, in the order given. ' +
    'Refused, as InvalidParams: blocks, a dotted key other than meta.<key>, a meta that is not an object, a bare blocks array, a title that is not a string, a key both set and unset, and a change after which the doc would not validate.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      set: { description: 'Keys and their values: title, or meta.<key>', type: 'object' },
      unset: { description: 'Keys to remove: title, or meta.<key>', type: 'array', items: { type: 'string' } },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const shown = (key) => JSON.stringify(clip(key));
// The value at `key` (title, or meta.<key>), as JSON text, or undefined when there is none.
const at = (doc, key) => {
  const meta = key.startsWith('meta.') ? doc.meta : undefined;
  const value = !key.includes('.') ? (Object.hasOwn(doc, key) ? doc[key] : undefined) : isMap(meta) && Object.hasOwn(meta, key.slice(5)) ? meta[key.slice(5)] : undefined;
  return value === undefined ? undefined : JSON.stringify(value);
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const set = args.set ?? {};
  const unset = args.unset ?? [];
  if (!isMap(set)) throw bad('set must be an object of keys and values, such as { "meta.lang": "nb" }');
  if (!Array.isArray(unset) || unset.some((key) => typeof key !== 'string')) throw bad('unset must be a list of keys, such as ["meta.summary"]');
  const keys = [...Object.keys(set), ...unset];
  if (keys.length === 0) throw bad('give set or unset with at least one key, such as set { "meta.lang": "nb" }');
  const empty = keys.find((key) => key === '');
  if (empty !== undefined) throw bad('a key is empty; give one such as title, or meta.<key>');
  const both = unset.find((key) => Object.hasOwn(set, key));
  if (both !== undefined) throw bad(`${shown(both)} is both set and unset; give it in one of them`);
  if (Object.hasOwn(set, 'title') && typeof set.title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(set.title)}`);
  const doc = structuredClone(args.doc);
  const changes = [...Object.entries(set).map(([key, value]) => ({ key, value })), ...unset.map((key) => ({ key, value: undefined }))];
  const done = setDoc(doc, changes);
  if (done.error) throw bad(done.error.replace('--doc cannot set blocks', 'set_doc cannot set blocks').replace(', or use --block', ' with apply_ops'));
  const check = validate(doc);
  if (!check.ok) {
    const first = check.errors[0];
    throw bad(`not changed, the doc would not validate: ${first.code} at ${first.path || '(root)'}: ${first.message}`);
  }
  const changed = keys.filter((key) => at(args.doc, key) !== at(doc, key));
  return result({ doc, changed }, false, 'set_doc');
}
