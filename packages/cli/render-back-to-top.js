// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone on a long page: a "Back to top" link fixed at the bottom right, and, when the page
// has a contents list, a "Back to contents" link at the end of each top-level section. Both are plain links, so they
// work with scripts off. No script at all: where the browser has scroll-linked CSS the fixed link shows once the reader
// has scrolled a screen down, elsewhere it is always shown. Smooth scrolling only when the reader welcomes motion;
// print hides both.

import { stats } from './doc-stats.js';

/** Pages over this many words get the links, unless meta.backToTop says otherwise. */
export const BACK_TO_TOP_WORDS = 2000;

/** Does the page for `doc` get the links: meta.backToTop true or false decides, else over 2,000 words. */
export function wantsBackToTop(doc) {
  const asked = Array.isArray(doc) ? undefined : doc?.meta?.backToTop;
  if (asked === true || asked === false) return asked;
  return stats(doc).words > BACK_TO_TOP_WORDS;
}

export const BACK_TO_TOP_STYLE = `<style>
.pd-back-to-top { position: fixed; right: 1rem; bottom: 1rem; z-index: 2; padding: .375rem .75rem; font-size: .875rem; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); border-radius: .375rem; }
.pd-back-to-top:focus-visible, .pd-back-to-contents a:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.pd-back-to-contents { margin: 1.5rem 0 0; font-size: .875rem; }
@supports (animation-timeline: scroll()) {
@keyframes pd-back-to-top { 0%, 99.9% { visibility: hidden; } 100% { visibility: visible; } }
.pd-back-to-top { animation: pd-back-to-top linear both; animation-timeline: scroll(root); animation-range: 0 100vh; }
}
@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
@media print { .pd-back-to-top, .pd-back-to-contents { display: none !important; } }
</style>`;

const TOP = '<span id="pd-top"></span>';
const END = '<a class="pd-back-to-top" href="#pd-top"><span aria-hidden="true">&#8593;</span> Back to top</a>';
export const BACK_TO_CONTENTS = '<p class="pd-back-to-contents"><a href="#pd-contents">Back to contents</a></p>';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * The rendered body `html` (one `<div class="bp-paper-surface">` around the blocks) with the first contents list
 * given id pd-contents and a "Back to contents" link closing each top-level section after it. A section is a
 * heading directly in the surface, at the top heading level after the list, with what follows up to the next such
 * heading or one above it; a lone heading at that level (a title) gives way to the level below. With no contents
 * list, or markup the walk cannot follow, the html comes back as it was.
 */
export function markSections(html) {
  const nav = html.indexOf('<nav class="bp-toc');
  if (nav < 0) return html;
  const heads = [];
  let open = 0;
  let close = -1;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*?(\/?)>/g)) {
    const name = m[2].toLowerCase();
    if (m[1]) {
      open -= 1;
      if (open < 0) return html;
      if (open === 0) close = m.index;
    } else {
      if (open === 1 && /^h[1-6]$/.test(name) && m.index > nav) heads.push({ rank: Number(name[1]), at: m.index });
      if (!m[3] && !VOID.has(name)) open += 1;
    }
  }
  if (open !== 0 || close < 0 || heads.length === 0) return html;
  const ranks = heads.map((h) => h.rank);
  let top = 6;
  for (const r of ranks) if (r < top) top = r;
  const below = ranks.filter((r) => r > top);
  if (ranks.filter((r) => r === top).length === 1 && below.length) {
    top = 6;
    for (const r of below) if (r < top) top = r;
  }
  // Where each top-level section ends: the next heading at or above its level, else the surface's end.
  const ends = [];
  let next = close;
  for (let i = heads.length - 1; i >= 0; i -= 1) {
    if (heads[i].rank === top) ends.push(next);
    if (heads[i].rank <= top) next = heads[i].at;
  }
  ends.reverse();
  let out = '';
  let from = 0;
  for (const at of ends) {
    out += html.slice(from, at) + BACK_TO_CONTENTS;
    from = at;
  }
  out += html.slice(from);
  return out.replace('<nav class="bp-toc', '<nav id="pd-contents" class="bp-toc');
}

/** The back-to-top parts of a standalone page: { style (for <head>), top (the anchor), end (the fixed link), script: '' }. */
export const backToTopParts = () => ({ style: BACK_TO_TOP_STYLE, top: TOP, end: END, script: '' });
