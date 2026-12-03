// SPDX-License-Identifier: Apache-2.0
// One listing of a set of docs for an index or tag page: each doc's title, excerpt, date, tags and size,
// newest first. Pure, no file access, so the MCP excerpt tool's docs (packages/mcp/excerpt-sets.js) and
// a folder listing in the CLI give the same rows. Dates and titles are read as feed reads them.

import { toExcerpt, toPlainText } from '@portable-doc/text';
import { isoOf, titleOf } from './commands/feed.js';
import { minutes, wordCount } from './doc-stats.js';

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** meta.tags as written: its non-empty strings, trimmed, each once, in order; [] when there are none. */
export function tagsOf(meta) {
  const list = Array.isArray(meta.tags) ? meta.tags : [];
  return [...new Set(list.filter((t) => typeof t === 'string').map((t) => t.trim()).filter(Boolean))];
}

/**
 * One row of the listing for the doc at `path`: { path, title, excerpt, date, updated, tags, words, minutes, draft }.
 * date is meta.date or meta.published and updated is meta.updated, each as an RFC 3339 time in UTC or null;
 * `want` is toExcerpt's options (words and or chars).
 */
export function indexItem(doc, path, want) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const words = wordCount(toPlainText(blocks));
  return {
    path,
    title: titleOf(doc, path),
    excerpt: toExcerpt(doc, want),
    date: isoOf(meta.date) ?? isoOf(meta.published),
    updated: isoOf(meta.updated),
    tags: tagsOf(meta),
    words,
    minutes: minutes(words),
    draft: meta.draft === true,
  };
}

/**
 * The listing of `docs` ([{ path, doc }]): { items } newest first, undated docs after the dated ones, ties by path.
 * A draft (meta.draft true) is left out unless `drafts`; `byTag` adds tags, each tag (sorted) to its items' paths in
 * listing order. `want` is toExcerpt's options, 40 words when not given.
 */
export function excerptIndex(docs, { want = { words: 40 }, drafts = false, byTag = false } = {}) {
  const items = docs
    .map(({ path, doc }) => indexItem(doc, path, want))
    .filter((item) => drafts || !item.draft)
    .sort((a, b) => (a.date === null) - (b.date === null) || (a.date === null ? 0 : Date.parse(b.date) - Date.parse(a.date)) || byText(a.path, b.path));
  if (!byTag) return { items };
  const tags = new Map();
  for (const item of items) for (const tag of item.tags) tags.set(tag, [...(tags.get(tag) ?? []), item.path]);
  return { items, tags: Object.fromEntries([...tags].sort(([a], [b]) => byText(a, b))) };
}
