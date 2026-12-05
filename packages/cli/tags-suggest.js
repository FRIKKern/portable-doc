// SPDX-License-Identifier: Apache-2.0
// tags --suggest: for each untagged doc (or every doc), the tags the folder already uses, each scored by the
// cosine of the doc's word weights and the summed word weights of the docs carrying it, as related weighs
// words. No model, no network: the same docs give the same scores.

import { wordWeights } from './commands/related.js';
import { isAllowed } from './lint-tags.js';
import { tagsOf } from './tags-core.js';

/**
 * For `docs` ([{ file, doc }]): [{ doc, tags: [{ tag, score }] }] in the docs' order, one row per doc without tags
 * (with `all`, every doc), each its `top` tags scoring `minScore` or more, best first, ties by tag. A doc's own
 * tags are never suggested to it; with `allowed` (lint.tags) only a tag it allows, nested ones too.
 */
export function suggestTags(docs, { top = 3, minScore = 0.3, all = false, allowed } = {}) {
  const { weights, norms } = wordWeights(docs);
  const policy = Array.isArray(allowed) && allowed.length ? new Set(allowed) : null;
  const tagSets = docs.map(({ doc }) => new Set(Array.from(tagsOf(doc), (t) => t.tag)));
  const sums = new Map();
  tagSets.forEach((tags, i) => {
    for (const tag of tags) {
      if (policy && !isAllowed(tag, policy)) continue;
      if (!sums.has(tag)) sums.set(tag, new Map());
      const sum = sums.get(tag);
      for (const [word, x] of weights[i]) sum.set(word, (sum.get(word) ?? 0) + x);
    }
  });
  const tags = [...sums.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const length = new Map(tags.map((tag) => [tag, Math.sqrt(Array.from(sums.get(tag).values()).reduce((s, x) => s + x * x, 0))]));
  const rows = [];
  docs.forEach(({ file }, i) => {
    if (!all && tagSets[i].size) return;
    const scored = [];
    for (const tag of tags) {
      if (tagSets[i].has(tag) || !norms[i] || !length.get(tag)) continue;
      const sum = sums.get(tag);
      let dot = 0;
      for (const [word, x] of weights[i]) dot += x * (sum.get(word) ?? 0);
      const score = dot / (norms[i] * length.get(tag));
      if (score >= minScore) scored.push({ tag, score: Math.round(score * 100) / 100 });
    }
    rows.push({ doc: file, tags: scored.sort((a, b) => b.score - a.score || (a.tag < b.tag ? -1 : 1)).slice(0, top) });
  });
  return rows;
}

/** `doc` (changed in place) with `tags` added after its meta.tags; the tags added, none when meta or meta.tags is not of their kind. */
export function addTags(doc, tags) {
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return [];
  if (doc.meta === undefined) doc.meta = {};
  const meta = doc.meta;
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta) || (meta.tags !== undefined && !Array.isArray(meta.tags))) return [];
  const have = new Set(meta.tags ?? []);
  const added = tags.filter((t) => !have.has(t));
  if (added.length) meta.tags = [...(meta.tags ?? []), ...added];
  return added;
}
