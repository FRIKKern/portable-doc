// SPDX-License-Identifier: Apache-2.0
// heading-repeats-title: a doc whose first block is a heading that only repeats the doc's title, as a doc
// imported from Markdown keeps its "# Install guide" line, so each rendered page shows the same words twice
// at its top. Off until lint.headingRepeatsTitle is true; the strict profile sets it. lint --fix removes the
// heading when no link reaches it and no other heading sits at its level. No file or process access, as
// lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isHeading, levelOf } from './block-walk.js';
import { links } from './link-list.js';
import { ownAnchorLinks } from './lint-linked.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Words compared as a reader sees them: case, punctuation and runs of spaces left out.
const plain = (text) => text.toLowerCase().replace(/\p{P}+/gu, ' ').replace(/\s+/g, ' ').trim();

/** A doc's title: its title, else its meta.title, trimmed; undefined when it has neither. */
export function titleOf(doc) {
  const title = [doc?.title, isMap(doc?.meta) ? doc.meta.title : undefined].find((t) => typeof t === 'string' && t.trim() !== '');
  return title?.trim();
}

// The first block when it is a heading whose words are the title's: { b, text, anchor }, else null.
function repeat(blocks, title) {
  const b = Array.isArray(blocks) ? blocks[0] : undefined;
  if (typeof title !== 'string' || plain(title) === '' || !isMap(b) || !isHeading(b)) return null;
  const text = toPlainText([b]).trim();
  if (plain(text) !== plain(title)) return null;
  const id = typeof b.id === 'string' && b.id.trim() !== '' ? b.id : null;
  return { b, text, anchor: id ?? (slug(text) || 'section') };
}

/** heading-repeats-title, when `on` (lint.headingRepeatsTitle): the first block when it is a heading that only repeats `title`. */
export function titleHeadingProblems(blocks, on, title, show = String) {
  const found = on === true ? repeat(blocks, title) : null;
  if (!found) return [];
  return [{ rule: 'heading-repeats-title', path: '/blocks/0', message: `the first heading "${show(found.text)}" only repeats the doc's title "${show(title)}", so pages show it twice; remove the heading` }];
}

/**
 * heading-repeats-title's fix, when `on`: removes the first block of `blocks` in place when it is a heading that only
 * repeats `title`, no link reaches its anchor (`linked`, a Map of #name to how many links reach it, as lint's
 * linkedAnchors; the doc's own #name links when unset) and no other top
 * heading sits at its level or above. { fixes, left }, each { rule, path, message }, `left` the heading kept with why.
 */
export function fixTitleHeading(blocks, { on, title, linked } = {}, skip = new Set()) {
  const found = on === true && !skip.has('heading-repeats-title') ? repeat(blocks, title) : null;
  const none = { fixes: [], left: [] };
  if (!found) return none;
  const path = '/blocks/0';
  const reach = (linked ?? ownAnchorLinks(links(blocks))).get(found.anchor) ?? 0;
  if (reach > 0) return { ...none, left: [{ rule: 'heading-repeats-title', path, message: `kept, as ${reach === 1 ? 'a link reaches' : `${reach} links reach`} its anchor #${found.anchor}` }] };
  const level = levelOf(found.b);
  const peer = blocks.findIndex((b, i) => i > 0 && isMap(b) && isHeading(b) && levelOf(b) <= level);
  if (peer !== -1) return { ...none, left: [{ rule: 'heading-repeats-title', path, message: `kept, as the h${levelOf(blocks[peer])} at /blocks/${peer} would lose the section above it` }] };
  blocks.splice(0, 1);
  return { fixes: [{ rule: 'heading-repeats-title', path, message: 'removed' }], left: [] };
}
