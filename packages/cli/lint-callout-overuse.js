// SPDX-License-Identifier: Apache-2.0
// callout-overuse: a section with more callouts than lint.maxCalloutsPerSection, or a doc whose callouts hold more
// than lint.maxCalloutShare of its words. When every second paragraph is a Note or Warning box, readers learn to
// skip the boxes, the one warning that matters too. Off until lint.calloutOveruse is true. No file or process
// access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { isHeading } from './block-walk.js';
import { wordCount } from './doc-stats.js';

/** The most callouts a section may hold before callout-overuse flags it, unless told otherwise. */
export const MAX_CALLOUTS_PER_SECTION = 2;
/** The most of a doc's words its callouts may hold before callout-overuse flags it, unless told otherwise. */
export const MAX_CALLOUT_SHARE = 0.2;
/** The range lint.maxCalloutShare takes. */
export const CALLOUT_SHARE_RANGE = [0.05, 0.9];

// The tones whose callouts are worth keeping in a box: the warnings, as callout-tone.js reads their aliases.
const KEEP = new Set(['warning', 'warn', 'danger', 'caution', 'error']);
const kept = (b) => typeof b.tone === 'string' && KEEP.has(b.tone.trim().toLowerCase());
const percent = (n) => `${Math.round(n * 100)}%`;
const toneSplit = (callouts) => {
  const keep = callouts.filter(kept).length;
  return `${callouts.length - keep} info or note, ${keep} warning or danger`;
};
const ADVICE = 'readers learn to skip the boxes, the one that matters too; keep the warning and danger callouts and turn info or note callouts into plain paragraphs';

/**
 * callout-overuse, when `on` (portable-doc.json lint.calloutOveruse): each section with more than `maxPerSection`
 * callouts, named at its heading (the part before the first heading at its first callout), a section running from a
 * heading to the next heading of any level so a callout counts once; and the doc, at its first callout, when its callouts hold
 * more than `maxShare` of its words. A callout inside another counts as part of it. `byPath` maps each block's
 * pointer to the block, nested ones too, in document order; `blocks` is the doc's blocks.
 */
export function calloutOveruseProblems(blocks, byPath, on, maxPerSection = MAX_CALLOUTS_PER_SECTION, maxShare = MAX_CALLOUT_SHARE, show = String) {
  if (on !== true) return [];
  const sections = [{ heading: null, path: null, callouts: [] }];
  let inside = null; // the pointer of the callout the walk is in
  for (const [path, b] of byPath) {
    if (inside !== null && path.startsWith(`${inside}/`)) continue;
    inside = null;
    if (isHeading(b)) sections.push({ heading: toPlainText([b]).trim(), path, callouts: [] });
    else if (b.type === 'callout') {
      inside = path;
      sections.at(-1).callouts.push({ b, path });
    }
  }
  const out = [];
  const all = [];
  const firstPath = sections.find((s) => s.callouts.length)?.callouts[0].path;
  for (const s of sections) {
    const callouts = s.callouts.map((c) => c.b);
    for (const b of callouts) all.push(b);
    if (callouts.length <= maxPerSection) continue;
    const where = s.path === null ? 'the part before the first heading' : `the section "${show(s.heading)}"`;
    out.push({ rule: 'callout-overuse', path: s.path ?? s.callouts[0].path, message: `${where} has ${callouts.length} callouts (${toneSplit(callouts)}), more than ${maxPerSection}; ${ADVICE}` });
  }
  const total = wordCount(toPlainText(blocks));
  const boxed = all.reduce((sum, b) => sum + wordCount(toPlainText([b])), 0);
  if (total > 0 && boxed / total > maxShare) {
    out.push({ rule: 'callout-overuse', path: firstPath, message: `the doc's ${all.length === 1 ? 'callout holds' : `${all.length} callouts hold`} ${boxed} of its ${total} words (${percent(boxed / total)}), more than ${percent(maxShare)} (${toneSplit(all)}); ${ADVICE}` });
  }
  return out;
}
