// SPDX-License-Identifier: Apache-2.0
// merge keeps the first doc's title, meta and other keys; this names each one a later input loses.

import { isDeepStrictEqual } from 'node:util';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => shown(typeof v === 'string' ? v : JSON.stringify(v));

/**
 * One stderr line for each envelope key (meta: each meta key) of the later input `doc` that
 * `merged` does not hold with the same value. `titles: false` (--headings, --title) leaves the title out.
 */
export function droppedKeys(merged, doc, name, titles = true) {
  if (!isMap(doc)) return [];
  const lines = [];
  // `held`: the object merged keeps it in; `k`: its key there.
  const note = (key, value, held, k) =>
    lines.push(`${name}: ${shown(key)} ${text(value)} left out; ${Object.hasOwn(held, k) ? `the merged doc keeps ${text(held[k])}` : 'the merged doc has none'}\n`);
  for (const [key, value] of Object.entries(doc)) {
    if (key === 'blocks') continue;
    if (key === 'title') {
      if (titles && !isDeepStrictEqual(value, merged.title)) lines.push(`${name}: title ${text(value)} left out\n`);
    } else if (key === 'meta' && isMap(value) && (isMap(merged.meta) || !Object.hasOwn(merged, 'meta'))) {
      const meta = isMap(merged.meta) ? merged.meta : {};
      for (const [k, v] of Object.entries(value)) if (!Object.hasOwn(meta, k) || !isDeepStrictEqual(v, meta[k])) note(`meta.${k}`, v, meta, k);
    } else if (!Object.hasOwn(merged, key) || !isDeepStrictEqual(value, merged[key])) note(key, value, merged, key);
  }
  return lines;
}
