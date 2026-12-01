// SPDX-License-Identifier: Apache-2.0
// `portable-doc set --doc`: change keys on the doc itself, such as title and meta.lang, not on a block.

import { shown } from './words.js';

// defineProperty, so a key such as __proto__ is an own field, as JSON.parse makes it.
const put = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Set `changes` ([{ key, value }], value undefined removes) on `doc` in place: a plain key such as
 * title, or meta.<key> (meta is made when missing). Returns { doc }, or { error } for blocks, a dotted
 * key other than meta.<key>, a meta that is not an object, or a bare blocks array (it has no keys).
 */
export function setDoc(doc, changes) {
  if (Array.isArray(doc)) return { error: 'a bare blocks array has no title or meta; give { "blocks": [...] } to set keys on the doc' };
  for (const { key, value } of changes) {
    if (key === 'blocks') return { error: '--doc cannot set blocks; set a block by its path or id, or use --block' };
    let target = doc;
    let field = key;
    if (key.includes('.')) {
      field = key.slice(key.indexOf('.') + 1);
      if (!key.startsWith('meta.') || field === '') return { error: `${shown(key)} is not a doc key; give one such as title, or meta.<key>` };
      if (!Object.hasOwn(doc, 'meta')) {
        if (value === undefined) continue;
        put(doc, 'meta', {});
      }
      target = doc.meta;
      if (!isPlain(target)) return { error: `meta is ${shown(JSON.stringify(target))}, not an object, so ${shown(key)} cannot be set` };
    }
    if (value === undefined) delete target[field];
    else put(target, field, value);
  }
  return { doc };
}
