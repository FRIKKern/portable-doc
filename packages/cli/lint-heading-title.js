// SPDX-License-Identifier: Apache-2.0
// lint's heading-repeats-title rule: a doc whose first block is a heading that only repeats its meta.title, as a doc
// imported from Markdown keeps its "# Install guide", so a rendered page shows the same words twice at the top.
// lint --fix removes that heading when no link reaches it and no other heading stands at its level or higher.

import { toPlainText } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isHeading, levelOf } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Words as compared: lowercased, punctuation dropped, runs of spaces one, none at either end.
const folded = (words) => words.toLowerCase().replace(/\p{P}+/gu, '').replace(/\s+/g, ' ').trim();

/** The doc's first block when it is a heading whose words, folded, are `title`'s (meta.title); else null. A doc with no title gives null. */
export function titleHeading(blocks, title) {
  const wanted = typeof title === 'string' ? folded(title) : '';
  const first = Array.isArray(blocks) ? blocks[0] : undefined;
  return wanted !== '' && isMap(first) && isHeading(first) && folded(toPlainText([first])) === wanted ? first : null;
}

/** heading-repeats-title, when `on` (portable-doc.json lint.headingRepeatsTitle, which the strict profile sets): the first block, if it repeats `meta`.title. */
export function headingTitleProblems(blocks, on, meta, show = String) {
  const title = isMap(meta) ? meta.title : undefined;
  const b = on === true ? titleHeading(blocks, title) : null;
  if (!b) return [];
  const message = `the first heading "${show(toPlainText([b]).trim())}" only repeats the doc title "${show(title.trim())}", so pages show it twice at the top; remove the heading`;
  return [{ rule: 'heading-repeats-title', path: '/blocks/0', message }];
}

/**
 * The fix, decided on `blocks` as they are: { remove, words, left }. `remove` is the heading to take out (null for none), `words` its words;
 * `left` holds why one was kept: a link reaches its anchor (`counts`, the links that reach each #name), or another
 * heading of its level or higher follows it in the doc's top list, so removing it would change the outline.
 */
export function titleHeadingFix(blocks, title, counts) {
  const b = titleHeading(blocks, title);
  if (!b) return { remove: null, left: [] };
  const words = toPlainText([b]).trim();
  // The first heading of the doc takes its own id or its words' slug, with no -2 of a repeat.
  const anchor = (typeof b.id === 'string' ? b.id.trim() : '') || slug(words) || 'section';
  const linked = counts?.get(anchor) ?? 0;
  const level = levelOf(b);
  const peer = blocks.slice(1).find((x) => isMap(x) && isHeading(x) && levelOf(x) <= level);
  const why = linked > 0
    ? `${linked === 1 ? 'a link reaches' : `${linked} links reach`} its anchor #${anchor}; move ${linked === 1 ? 'it' : 'them'} and remove the heading by hand`
    : peer ? `the h${levelOf(peer)} heading "${toPlainText([peer]).trim()}" follows at its level, so removing it would change the outline` : null;
  return why ? { remove: null, left: [{ rule: 'heading-repeats-title', path: '/blocks/0', message: why }] } : { remove: b, words, left: [] };
}
