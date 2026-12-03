// SPDX-License-Identifier: Apache-2.0
// The tags across docs, in meta.tags and as #tag nodes or marks: list them with their counts,
// group near-duplicates, and rename or remove one everywhere. Shared by the MCP tags tool and
// `portable-doc tags`; nothing here reads or writes a file.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A tag's group key for --similar: case folded, hyphens out and a plural s off each part. */
export const similarKey = (tag) => tag.toLowerCase().split('/').map((p) => p.replace(/-/g, '').replace(/(.)s$/, '$1')).join('/');
const tagName = (v) => (typeof v.name === 'string' ? v.name : isMap(v.attrs) && typeof v.attrs.name === 'string' ? v.attrs.name : undefined);

/** Each tag in `doc`: { tag, at, meta, index } for meta.tags, { tag, at, list, index, node } for a #tag node or mark that list holds at index. */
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

const under = (tag, old) => tag === old || tag.startsWith(`${old}/`);

/** Rename `from` to `to` (or remove it when `to` is null) in `doc`, in place, nested tags too: [{ at, before, after }]. */
export function retag(doc, from, to) {
  const changes = [];
  const found = [...tagsOf(doc)].filter((t) => under(t.tag, from));
  // Back to front, so a node taken out of a list leaves the earlier indexes as they were.
  for (const t of found.filter((t) => !t.meta).reverse()) {
    const after = to === null ? null : to + t.tag.slice(from.length);
    if (after === null) t.list.splice(t.index, 1);
    else if (typeof t.node.name === 'string') t.node.name = after;
    else t.node.attrs.name = after;
    changes.unshift({ at: t.at, before: `#${t.tag}`, after: after === null ? null : `#${after}` });
  }
  const metaChanges = [];
  if (found.some((t) => t.meta)) {
    const next = [];
    for (const tag of doc.meta.tags) {
      const after = typeof tag !== 'string' || !under(tag, from) ? tag : to === null ? null : to + tag.slice(from.length);
      if (after !== tag) metaChanges.push({ at: '/meta/tags', before: tag, after });
      if (after !== null && !next.includes(after)) next.push(after);
    }
    doc.meta.tags = next;
  }
  return [...metaChanges, ...changes];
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
