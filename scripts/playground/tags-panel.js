// The playground's Tags panel: every tag of an Open folder (meta.tags and #tag nodes) with its count, read
// by the same walker portable-doc tags uses (bundled), nested tags under their parent, a tag a click
// filters the file list to, and the tags portable-doc tags --similar would group flagged with their siblings.
// Plain functions on a plain folder, so the tests run them without a browser.
import { similar, tagRows, tagsOf } from '../../packages/cli/tags-core.js';

// The tags of a doc's `text` in order, each use once; text that is not a doc has none.
function tagsIn(text) {
  try {
    const doc = JSON.parse(text);
    return doc !== null && typeof doc === 'object' ? [...tagsOf(doc)].map((t) => t.tag) : [];
  } catch {
    return [];
  }
}

// The nearest tag above `tag` that is a row of its own (ops for ops/oncall), or null.
function parentOf(tag, known) {
  const parts = tag.split('/');
  for (let n = parts.length - 1; n > 0; n--) {
    const up = parts.slice(0, n).join('/');
    if (known.has(up)) return up;
  }
  return null;
}

/**
 * The Tags panel of `folder`, `kept` the one built before (or null): only docs whose text changed are read
 * again. { rows, tags, texts }: rows [{ tag, name, count, docs, depth, similar }] most used first, as
 * portable-doc tags lists them, each nested tag right under its parent (`name` its last part, `depth` how
 * deep) and `similar` the other tags of its --similar group ([] for none).
 */
export function tagsPanel(folder, kept = null) {
  const tags = new Map();
  const texts = new Map();
  for (const doc of folder.docs) {
    tags.set(doc.path, kept?.texts.get(doc.path) === doc.text ? kept.tags.get(doc.path) : tagsIn(doc.text));
    texts.set(doc.path, doc.text);
  }
  // Each doc's tags as meta.tags, so tagRows counts them as it counts the docs themselves.
  const flat = tagRows(folder.docs.map((d) => ({ file: d.path, doc: { meta: { tags: tags.get(d.path) } } })));
  const siblings = new Map();
  for (const group of similar(flat)) for (const { tag } of group.tags) siblings.set(tag, group.tags.map((t) => t.tag).filter((t) => t !== tag));
  const known = new Set(flat.map((r) => r.tag));
  const children = new Map();
  for (const row of flat) {
    const up = parentOf(row.tag, known);
    if (!children.has(up)) children.set(up, []);
    children.get(up).push(row);
  }
  const rows = [];
  const add = (parent, depth) => {
    for (const row of children.get(parent) ?? []) {
      rows.push({ ...row, name: parent === null ? row.tag : row.tag.slice(parent.length + 1), depth, similar: siblings.get(row.tag) ?? [] });
      add(row.tag, depth + 1);
    }
  };
  add(null, 0);
  return { rows, tags, texts };
}

/** A click on `tag` with `picked` the tag picked before (or null): the tag the list is filtered to, null for none. */
export const pickTag = (picked, tag) => (picked === tag ? null : tag);

/** The indexes of the folder's docs the file list shows: those using `picked`, or every doc for no tag or one no doc uses now. */
export function shownDocs(folder, panel, picked) {
  const row = picked === null ? undefined : panel.rows.find((r) => r.tag === picked);
  const all = folder.docs.map((_, index) => index);
  return row ? all.filter((index) => row.docs.includes(folder.docs[index].path)) : all;
}
