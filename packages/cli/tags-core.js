// SPDX-License-Identifier: Apache-2.0
// The tags of docs, alone: nothing Node-only, so the playground bundles it for its folder's Tags panel;
// `portable-doc tags` (commands/tags.js) lists, groups and rewrites tags with the same code, and lint's
// tag-unknown (lint-tags.js) finds and renames them with it too.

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
  // One frame per open list or object, so a tag deep in the doc is handed out in one step, not through a
  // generator for every level above it (the depth runs to MAX_VALUE_DEPTH).
  const stack = [];
  const enter = (v, at, depth) => {
    if (depth >= MAX_VALUE_DEPTH || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) stack.push({ list: v, entries: null, at, depth, i: 0 });
    else stack.push({ list: null, entries: Object.entries(v), at, depth, i: 0 });
  };
  enter(Array.isArray(doc) ? doc : doc.blocks, Array.isArray(doc) ? '' : '/blocks', 0);
  while (stack.length) {
    const frame = stack[stack.length - 1];
    const v = frame.list;
    if (v !== null) {
      if (frame.i >= v.length) {
        stack.pop();
        continue;
      }
      const i = frame.i++;
      const x = v[i];
      const name = isMap(x) && x.type === 'tag' ? tagName(x) : undefined;
      if (name !== undefined) yield { tag: name, at: `${frame.at}/${i}`, list: v, index: i, node: x };
      else enter(x, `${frame.at}/${i}`, frame.depth + 1);
    } else {
      if (frame.i >= frame.entries.length) {
        stack.pop();
        continue;
      }
      const [k, x] = frame.entries[frame.i++];
      enter(x, `${frame.at}/${k}`, frame.depth + 1);
    }
  }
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

const under = (tag, old) => tag === old || tag.startsWith(`${old}/`);

/** Rename `from` to `to` (or remove it when `to` is null) in `doc`, in place: [{ at, before, after }]. */
export function retag(doc, from, to) {
  const found = [...tagsOf(doc)].filter((t) => under(t.tag, from));
  const inBlocks = found.filter((t) => !t.meta);
  let changes;
  if (to === null && removable(inBlocks)) changes = removeAll(inBlocks);
  else {
    changes = [];
    // Back to front, so a node taken out of a list leaves the earlier indexes as they were.
    for (let n = inBlocks.length - 1; n >= 0; n--) {
      const t = inBlocks[n];
      const after = to === null ? null : to + t.tag.slice(from.length);
      if (after === null) t.list.splice(t.index, 1);
      else if (typeof t.node.name === 'string') t.node.name = after;
      else t.node.attrs.name = after;
      changes.push({ at: t.at, before: `#${t.tag}`, after: after === null ? null : `#${after}` });
    }
    changes.reverse();
  }
  const metaChanges = [];
  if (found.some((t) => t.meta)) {
    const next = [];
    const kept = new Set();
    for (const tag of doc.meta.tags) {
      const after = typeof tag !== 'string' || !under(tag, from) ? tag : to === null ? null : to + tag.slice(from.length);
      if (after !== tag) metaChanges.push({ at: '/meta/tags', before: tag, after });
      if (after !== null && !kept.has(after)) kept.add(after), next.push(after);
    }
    doc.meta.tags = next;
  }
  return [...metaChanges, ...changes];
}

/**
 * Whether the tags in `found` can be taken out of their lists in one pass each, with the same lists left as one splice
 * per tag, back to front, would leave them: each list is a plain array whose elements and length can be written and
 * deleted, and is reached once (a list shared or holding itself is reached more than once, and keeps the splices).
 */
function removable(found) {
  const last = new Map(); // list → the index of its tag seen last
  for (const t of found) {
    const seen = last.get(t.list);
    if (seen !== undefined && seen >= t.index) return false;
    last.set(t.list, t.index);
  }
  for (const list of last.keys()) {
    if (Object.getPrototypeOf(list) !== Array.prototype || !Object.isExtensible(list)) return false;
    if (!Object.getOwnPropertyDescriptor(list, 'length').writable) return false;
    for (const key of Object.keys(list)) {
      const d = Object.getOwnPropertyDescriptor(list, key);
      if (!d.writable || !d.configurable) return false;
    }
  }
  return true;
}

/** Take each tag in `found` out of its list, every list in one pass: the changes, in document order. */
function removeAll(found) {
  const byList = new Map(); // list → the indexes to take out, ascending
  for (const t of found) {
    const indexes = byList.get(t.list);
    if (indexes) indexes.push(t.index);
    else byList.set(t.list, [t.index]);
  }
  for (const [list, indexes] of byList) {
    let w = indexes[0];
    let n = 0;
    const length = list.length;
    for (let r = w; r < length; r++) {
      if (n < indexes.length && indexes[n] === r) {
        n++;
        continue;
      }
      if (r in list) list[w] = list[r];
      else delete list[w];
      w++;
    }
    list.length = w;
  }
  return found.map((t) => ({ at: t.at, before: `#${t.tag}`, after: null }));
}
