// SPDX-License-Identifier: Apache-2.0
// render --standalone on a long page: a way back up. A "Back to top" link sits fixed at the bottom right, and where the
// browser has scroll-driven animations it stays hidden until the reader has scrolled a screen down; with scripts off it
// works the same, as it needs none, and a browser without them always shows it. When the page holds a contents list,
// each top-level section ends with a small "Back to contents" link to it. Both are plain links, hidden in print; the
// jump is smooth only when the reader has not asked for reduced motion.

import { stats } from './doc-stats.js';

/** Pages over this many words get the links, unless meta.backToTop says otherwise. */
export const BACK_TO_TOP_WORDS = 2000;

/** Does the page for `doc` get the links: meta.backToTop true or false decides, else over 2,000 words. */
export function wantsBackToTop(doc) {
  const asked = Array.isArray(doc) ? undefined : doc?.meta?.backToTop;
  if (asked === true || asked === false) return asked;
  return stats(doc).words > BACK_TO_TOP_WORDS;
}

export const BACK_TO_CONTENTS = '<p class="pd-back-contents"><a href="#pd-contents">Back to contents</a></p>';

// Hidden over the first screen of scrolling (the keyframes hold it hidden for the range, and with no fill after it the
// link shows), only where the browser can tie an animation to scrolling; elsewhere the link is always there.
const STYLE = `<style>
.pd-back-top { position: fixed; right: 1rem; bottom: 1rem; z-index: 3; padding: .375rem .75rem; font-size: .875rem; background: Canvas; color: LinkText; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); border-radius: .375rem; box-shadow: 0 2px 8px color-mix(in srgb, CanvasText 15%, transparent); }
.pd-back-contents { margin: 1.5rem 0 0; font-size: .875rem; }
@supports (animation-timeline: scroll()) {
@keyframes pd-back-top-wait { from, to { visibility: hidden; opacity: 0; } }
.pd-back-top { animation: pd-back-top-wait linear backwards; animation-timeline: scroll(root); animation-range: 0 100vh; }
}
@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
@media print { .pd-back-top, .pd-back-contents { display: none !important; } }
</style>`;

const TOP = '<div id="pd-top"></div>';
const END = '<a class="pd-back-top" href="#pd-top">Back to top</a>';

/** The page parts: { style (for <head>), top (the anchor before <main>), end (the fixed link), script: '' (none needed) }. */
export const backToTopParts = () => ({ style: STYLE, top: TOP, end: END, script: '' });

/**
 * The rendered body with "Back to contents" at the end of each top-level section, when it holds a contents list (the
 * first, which gets the id pd-contents). Top-level sections start at the highest heading level on the page; the links
 * go before each such heading but the first, and at the end of the body. With no contents list or heading, unchanged.
 */
export function withSectionLinks(html) {
  if (!/<nav class="bp-toc[ "]/.test(html)) return html;
  const heads = [...html.matchAll(/<h([1-6])[\s>]/g)];
  if (heads.length === 0) return html;
  const top = Math.min(...heads.map((m) => Number(m[1])));
  const starts = heads.filter((m) => Number(m[1]) === top).map((m) => m.index).slice(1);
  let out = '';
  let at = 0;
  for (const i of starts) {
    out += `${html.slice(at, i)}${BACK_TO_CONTENTS}`;
    at = i;
  }
  out += html.slice(at);
  // The body is the renderer's one surface <div>; the last section ends just before it closes.
  const close = out.lastIndexOf('</div>');
  out = close === -1 ? `${out}${BACK_TO_CONTENTS}` : `${out.slice(0, close)}${BACK_TO_CONTENTS}${out.slice(close)}`;
  return out.replace(/<nav class="bp-toc/, '<nav id="pd-contents" class="bp-toc');
}
