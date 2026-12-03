// SPDX-License-Identifier: Apache-2.0
// The outline tool's docs argument: each doc's headings under its name, or one contents list for the set,
// as portable-doc outline <folder> gives them for the same docs written as files under those names.

import { outline, pick } from '../cli/commands/outline.js';
import { folderToc, titleOf } from '../cli/outline-folder.js';

export const MAX_OUTLINE_DOCS = 200;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// The folder walk's order: names sorted as strings, so the list reads as outline <folder> prints it.
const sorted = (docs) => [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** { docs: [{ name, title, headings }] }, each heading with its anchor when `anchors`; or { markdown } when `markdown`. */
export function outlineDocs(docs, { anchors = false, markdown = false } = {}) {
  const set = sorted(docs);
  if (markdown) return { markdown: folderToc(set.map(({ name, doc }) => ({ file: name, doc })), '.html') };
  return { docs: set.map(({ name, doc }) => ({ name, title: titleOf(doc, name), headings: pick(outline(blocksOf(doc)), { anchors }).headings })) };
}
