// SPDX-License-Identifier: Apache-2.0
// publish --to hugo: each doc's place in a Hugo content tree, its weight from the outline and its front matter.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIndex = (id) => /^index$/i.test(id.split('/').pop());

/** A doc's page under content/: <id>.md (with bundles <id>/index.md), and an index doc as its folder's _index.md. */
export function hugoPage(id, bundles) {
  const dir = id.split('/').slice(0, -1).join('/');
  if (isIndex(id)) return `${dir === '' ? '' : `${dir}/`}_index.md`;
  return bundles ? `${id}/index.md` : `${id}.md`;
}

/** The folder a page's resources sit in with bundles: its own bundle, or its section's for an _index.md. */
export const bundleDir = (page) => page.slice(0, page.lastIndexOf('/') + 1);

/** Each doc's weight by id: its place in the outline (nav tree, depth first), from 1, so siblings sort as the outline does. */
export function hugoWeights(nav) {
  const weights = new Map();
  const walk = (items) => items.forEach((n) => (n.folder === undefined ? weights.set(n.id, weights.size + 1) : walk(n.items)));
  walk(nav);
  return weights;
}

/** A page path or #anchor a ref "..." shortcode cannot hold as written: publish leaves such a link as the doc has it. */
export const refUnsafe = (page, anchor) => /[\s"\\`{}:?#]/.test(page) || /[\s"\\`{}]/.test(anchor);

/**
 * The doc (a copy, changed in place) with the front matter a Hugo page wants: its title (the file's
 * name when it has none), its own meta kept (date, draft, tags), weight from the outline and, when
 * `menu` is set and the page sits at the top of content/, menus = "main".
 */
export function hugoFront(copy, id, title, weight, menu) {
  const doc = Array.isArray(copy) ? { blocks: copy } : copy;
  if (typeof doc.title !== 'string' || doc.title.trim() === '') doc.title = title;
  const meta = { ...(isMap(doc.meta) ? doc.meta : {}), weight };
  const depth = id.split('/').length - (isIndex(id) ? 1 : 0);
  if (menu && depth <= 1) meta.menus = 'main';
  doc.meta = meta;
  return doc;
}
