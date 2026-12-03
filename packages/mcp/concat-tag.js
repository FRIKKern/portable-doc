// SPDX-License-Identifier: Apache-2.0
// concat with tag: the topic doc merge --by-tag builds, from { name, doc } entries in place of files.
import { topicDoc } from '../cli/commands/merge.js';
import { topicParts } from '../cli/merge-topics.js';
import { bad } from './tool-kit.js';
import { named } from './outline-sets.js';

/** Where in its part a rename or relink is, as merge --by-tag names it on stderr. */
const row = ({ input, from, to, path }) => ({ name: input, from, to, path });

/**
 * The topic doc of `tag` among `docs` ([{ name, doc }], in the order given), as merge --by-tag builds it from
 * files of those names: each doc whose meta.tags hold the tag, and with `sections` each other doc's top-level
 * sections whose heading holds #tag, under a heading linking back to ./name, after an opening paragraph; with
 * `byDate` oldest first. { doc, parts (the names, in order), renamed, relinked }; a tag no doc carries gives doc null and a message.
 */
export function concatTag(docs, tag, size, { sections = false, byDate = false } = {}) {
  if (typeof tag !== 'string' || tag.trim() === '' || tag.startsWith('#')) throw bad('tag must be a tag, without its #, such as billing');
  // The names are checked as outline checks them; the order stays the one given.
  named(docs, size);
  const parts = docs.map(({ name, doc }) => ({ name, doc, file: name }));
  const topic = topicDoc(parts, tag, { sections, byDate }, { level: 2, depth: undefined, output: null });
  if (topic === null) {
    const message = `no doc carries the tag ${tag}${sections ? '' : ' in meta.tags; sections reads #tag headings too'}`;
    return { doc: null, parts: [], renamed: [], relinked: [], message };
  }
  // The names of the docs the parts came from, in the topic doc's order.
  const names = topicParts(parts, tag, { withSections: sections, byDate }).map((p) => p.name);
  return { doc: topic.doc, parts: names, renamed: topic.renames.map(row), relinked: topic.relinks.map(row) };
}
