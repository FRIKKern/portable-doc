// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats --by tag|kind|owner`: the docs' counts summed per tag, doc kind or owner, so a team sees which
// topics or owners carry the most docs and which are thin. Counted and printed as --by folder counts and prints them.

import { tagsOf } from './tags-core.js';

/** What --by takes beside folder. */
export const GROUP_BYS = ['tag', 'kind', 'owner'];
/** The group of a doc that has no tag, kind or owner. */
export const NONE = '(none)';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const names = (v) => [v].flat().filter((x) => typeof x === 'string' && x.trim() !== '');

/**
 * The groups `doc` counts under for `by`, each once: its tags (meta.tags and #tags), its kind (meta.kind, else the kind
 * `kindOf(file)` matches) or its owners (meta.owner, a name or a list); [NONE] when it has none.
 */
export function groupsOf(by, doc, file, kindOf) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const found =
    by === 'tag' ? [...tagsOf(doc)].map((t) => t.tag) : by === 'kind' ? names(meta.kind ?? kindOf?.(file)) : names(meta.owner);
  const set = [...new Set(found.filter((t) => t !== ''))];
  return set.length ? set : [NONE];
}

/** Whether `rows` hold more docs than `total`: a doc with several tags (or owners) counts under each. */
export const overlaps = (rows, total) => rows.reduce((n, r) => n + r.docs, 0) > total.docs;
/** The note under such a report; '' when the groups do not overlap. */
export const overlapNote = (by, rows, total) =>
  overlaps(rows, total) ? `note: a doc with more than one ${by} counts under each, so the groups add up to more than the total\n` : '';
