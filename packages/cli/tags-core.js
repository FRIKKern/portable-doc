// SPDX-License-Identifier: Apache-2.0
// The tags of docs, alone: nothing Node-only, so the playground bundles it for its folder's Tags panel;
// `portable-doc tags` (commands/tags.js) lists, groups and rewrites tags with the same code.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A tag's group key for --similar: case folded, hyphens out and a plural s off each part. */
export const similarKey = (tag) => tag.toLowerCase().split('/').map((p) => p.replace(/-/g, '').replace(/(.)s$/, '$1')).join('/');
const tagName = (v) => (typeof v.name === 'string' ? v.name : isMap(v.attrs) && typeof v.attrs.name === 'string' ? v.attrs.name : undefined);

/** Each tag in `doc`: { tag, at, holder, key, index }, where holder[key] is the name, or holder (a list) holds the node at index. */
export function* tagsOf(doc) {
  if (isMap(doc) && isMap(doc.meta) && Array.isArray(doc.meta.tags)) {
    for (const [i, tag] of doc.meta.tags.entries()) if (typeof tag === 'string') yield { tag, at: '/meta/tags', meta: true, index: i };
  }
  const walk = function* (v, at, depth) {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const x = v[i];
        const name = isMap(x) && x.type === 'tag' ? tagName(x) : undefined;
        if (name !== undefined) yield { tag: name, at: `${at}/${i}`, list: v, index: i, node: x };
        else yield* walk(x, `${at}/${i}`, depth + 1);
      }
      return;
    }
    for (const [k, x] of Object.entries(v)) yield* walk(x, `${at}/${k}`, depth + 1);
  };
  yield* walk(Array.isArray(doc) ? doc : doc.blocks, Array.isArray(doc) ? '' : '/blocks', 0);
}

/** The rows of `docs` ([{ file, doc }]): [{ tag, count, docs }], most used first. */
export function tagRows(docs) {
  const rows = new Map();
  for (const { file, doc } of docs) {
    for (const { tag } of tagsOf(doc)) {
      const row = rows.get(tag) ?? { tag, count: 0, docs: [] };
      rows.set(tag, row);
      row.count++;
      if (row.docs.at(-1) !== file) row.docs.push(file);
    }
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

/** The groups of `rows` that differ only by case, a plural s or a hyphen: [{ uses, tags: [{ tag, count }] }], two tags or more. */
export function similar(rows) {
  const groups = new Map();
  for (const { tag, count } of rows) {
    const key = similarKey(tag);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ tag, count });
  }
  return [...groups.values()].filter((g) => g.length > 1).map((tags) => ({ uses: tags.reduce((n, t) => n + t.count, 0), tags })).sort((a, b) => b.uses - a.uses);
}
