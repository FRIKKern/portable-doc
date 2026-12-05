// SPDX-License-Identifier: Apache-2.0
// tag-unknown: with portable-doc.json's lint.tags, the team's allowed tags, each tag in meta.tags or a
// #tag node outside the list (a nested tag counts when its parent is in it: ops/oncall under ops) is
// named with the closest allowed tag; lint --fix renames a clear one with retag, as tags --rename does.
// Nothing Node-only, so the playground bundles it.

import { distance } from './closest.js';
import { retag, similarKey, tagsOf } from './tags-core.js';

/** Is `tag` allowed by the Set `allowed`: in it, or nested under a tag in it. */
export function isAllowed(tag, allowed) {
  const parts = tag.split('/');
  for (let n = 1; n <= parts.length; n++) if (allowed.has(parts.slice(0, n).join('/'))) return true;
  return false;
}

const far = (a, b) => distance(a.toLowerCase(), b.toLowerCase());

/**
 * The allowed tag closest to `tag`: { from, into, to, clear }. The whole tag is matched first, then its parent
 * and up, so Ops/oncall goes to ops/oncall: an allowed tag that folds alike, as tags --similar folds
 * (case, a hyphen, a plural s), else one within two edits. `from` is the part to rename, `into` the allowed
 * tag it becomes, `to` the whole tag after, `clear` when exactly one allowed tag is that near. With none near, the nearest by edits, not clear.
 */
export function closestTag(tag, allowed) {
  const parts = tag.split('/');
  for (let n = parts.length; n >= 1; n--) {
    const from = parts.slice(0, n).join('/');
    const folded = allowed.filter((a) => similarKey(a) === similarKey(from));
    const near = folded.length ? folded : allowed.filter((a) => far(from, a) <= 2);
    if (near.length) return { from, into: near[0], to: near[0] + tag.slice(from.length), clear: near.length === 1 };
  }
  let best = allowed[0];
  for (const a of allowed) if (far(tag, a) < far(tag, best)) best = a;
  return { from: tag, into: best, to: best, clear: false };
}

const listed = (tags) => Array.isArray(tags) && tags.length > 0;

/**
 * tag-unknown's problems in a doc's `blocks` and `meta`, with `tags` the allowed list (none when unset):
 * { rule, path, message }, meta.tags first, then each #tag node at the block `place(at)` names.
 */
export function tagProblems(blocks, meta, tags, show = String, place = (at) => at) {
  if (!listed(tags)) return [];
  const allowed = new Set(tags);
  const out = [];
  for (const t of tagsOf({ meta, blocks })) {
    if (isAllowed(t.tag, allowed)) continue;
    const near = closestTag(t.tag, tags);
    const path = t.meta ? `/meta/tags/${t.index}` : place(t.at);
    out.push({ rule: 'tag-unknown', path, message: `the tag ${show(t.tag)} is not in lint.tags; the closest allowed tag is ${show(near.to)}: rename it, or add it to lint.tags` });
  }
  return out;
}

/**
 * lint --fix for tag-unknown, on `doc` in place: each tag outside `tags` with exactly one allowed tag
 * near (closestTag's clear) renamed to it everywhere in the doc by retag, as tags --rename does.
 * [{ rule, path, message }], message `Ops -> ops` (`#Ops -> #ops` for a node); none when `skip` has the rule.
 */
export function fixTags(doc, tags, skip = new Set()) {
  if (!listed(tags) || skip.has('tag-unknown')) return [];
  const allowed = new Set(tags);
  const renames = new Map();
  for (const t of tagsOf(doc)) {
    if (isAllowed(t.tag, allowed)) continue;
    const near = closestTag(t.tag, tags);
    if (near.clear && !renames.has(near.from)) renames.set(near.from, near.into);
  }
  const fixes = [];
  for (const [from, to] of renames) {
    for (const c of retag(doc, from, to)) fixes.push({ rule: 'tag-unknown', path: c.at, message: `${c.before} -> ${c.after}` });
  }
  return fixes;
}
