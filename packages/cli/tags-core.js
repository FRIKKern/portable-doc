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
      if (!(frame.i < v.length)) {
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
  const plan = to === null ? removalPlan(inBlocks) : null;
  let changes;
  if (plan !== null) changes = removeAll(inBlocks, plan);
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

const isIndex = (key) => typeof key === 'string' && key !== '4294967295' && String(key >>> 0) === key;

/**
 * Whether a splice on `list` runs no code of the doc's and cannot throw, so taking its tags out in one pass leaves it as
 * the splices would and nothing can see the difference: a plain array (Array.prototype, extensible) whose length is
 * writable, whose every index is a plain value that can be written, listed and deleted (no getter, setter or lock), and
 * that has no other own key: a splice reads `constructor` for the list it returns, so an own one may throw or run code.
 */
function ordinary(list) {
  if (Object.getPrototypeOf(list) !== Array.prototype || !Object.isExtensible(list)) return false;
  for (const key of Reflect.ownKeys(list)) {
    const d = Reflect.getOwnPropertyDescriptor(list, key);
    if (key === 'length') {
      if (!d.writable) return false;
    } else if (!isIndex(key) || !(Object.hasOwn(d, 'value') && d.writable && d.enumerable && d.configurable)) return false;
  }
  return true;
}

/**
 * How to take the tags in `found` out of their lists, list by list: list → its indexes, ascending, when one pass does
 * what one splice per tag, back to front, does (the list is reached once and each index is inside it), else list →
 * null, one splice per tag. null for all of `found` when any list is not ordinary: a splice there may throw or run the
 * doc's code, so every list keeps the splices, in their order.
 */
function removalPlan(found) {
  const plan = new Map();
  for (const t of found) {
    if (!plan.has(t.list)) {
      if (!ordinary(t.list)) return null;
      plan.set(t.list, []);
    }
    const indexes = plan.get(t.list);
    if (indexes === null) continue;
    // A list reached twice (shared, or holding itself) gives its indexes again; one a getter left past the end is a no-op splice.
    if ((indexes.length && indexes[indexes.length - 1] >= t.index) || !(t.index < t.list.length)) plan.set(t.list, null);
    else indexes.push(t.index);
  }
  return plan;
}

/** `list` with the items at `indexes` (ascending, inside it) taken out in one pass, holes kept as holes, as splices would. */
function compact(list, indexes) {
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

/**
 * Take each tag in `found` out of its list by `plan`, back to front as the splices go: a list taken in one pass is
 * taken when its first tag comes up, the last point its splices would touch it. The changes, in document order.
 */
function removeAll(found, plan) {
  for (let n = found.length - 1; n >= 0; n--) {
    const t = found[n];
    const indexes = plan.get(t.list);
    if (indexes === null) t.list.splice(t.index, 1);
    else if (indexes[0] === t.index) compact(t.list, indexes);
  }
  return found.map((t) => ({ at: t.at, before: `#${t.tag}`, after: null }));
}
