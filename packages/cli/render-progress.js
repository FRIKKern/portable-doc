// SPDX-License-Identifier: Apache-2.0
// render --standalone --progress: a thin reading-progress bar fixed at the top of the page and an "N min left" note,
// from each top-level section's reading time as stats --sections counts it. The page holds a small JSON list of
// [heading id, minutes]; the script reads only that and the page's own scroll, and stores and sends nothing.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { sectionStats } from './section-stats.js';

// The script: on scroll, once a frame, the bar's width and aria-valuenow, and the minutes of each section not yet passed.
// A section is passed once the next one's heading is above the top of the window, the last one at the page's end.
export const PROGRESS_SCRIPT = `(() => {
const rows = JSON.parse(document.getElementById('pd-progress-sections').textContent);
const box = document.getElementById('pd-progress');
const bar = document.getElementById('pd-progress-bar');
const fill = bar.firstElementChild;
const note = document.getElementById('pd-progress-left');
const starts = rows.map((r) => (r[0] === null ? null : document.getElementById(r[0])));
let queued = false;
const update = () => {
  queued = false;
  const room = document.documentElement.scrollHeight - window.innerHeight;
  const done = room <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((window.scrollY / room) * 100)));
  fill.style.width = done + '%';
  bar.setAttribute('aria-valuenow', String(done));
  let left = 0;
  for (let i = 0; i < rows.length; i++) {
    const next = starts[i + 1];
    const passed = i + 1 < rows.length ? next !== null && next.getBoundingClientRect().top <= 0 : done >= 100;
    if (!passed) left += rows[i][1];
  }
  note.textContent = left > 0 ? left + ' min left' : 'Read to the end';
};
const queue = () => {
  if (queued) return;
  queued = true;
  window.requestAnimationFrame(update);
};
window.addEventListener('scroll', queue, { passive: true });
window.addEventListener('resize', queue);
box.hidden = false;
update();
})();
`;

const STYLE = `<style>
.pd-progress-bar { position: fixed; top: 0; left: 0; right: 0; height: 4px; z-index: 3; background: color-mix(in srgb, CanvasText 12%, transparent); }
.pd-progress-bar > span { display: block; height: 100%; width: 0; background: var(--pd-accent, Highlight); }
.pd-progress-left { position: fixed; top: 8px; right: .75rem; z-index: 3; padding: .125rem .5rem; font-size: .8125rem; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); border-radius: .25rem; }
@media (prefers-reduced-motion: no-preference) { .pd-progress-bar > span { transition: width .15s linear; } }
@media print { .pd-progress { display: none !important; } }
</style>`;

/** Each top-level section of `doc` as stats --sections reads it: [heading id or null, minutes], ids as --heading-ids writes them. */
export function progressSections(doc) {
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [];
  const heads = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) heads.push({ text: toPlainText([b]).replace(/\s+/g, ' ').trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const ids = new Map(anchors(heads).map((name, i) => [heads[i].path, name]));
  return sectionStats(blocks).map((s) => [s.heading === null ? null : (ids.get(s.path) ?? null), s.minutes]);
}

/** Does `doc` ask for the progress bar itself: meta.progress true. */
export const metaProgress = (doc) => !Array.isArray(doc) && doc?.meta?.progress === true;

/**
 * The progress parts of a standalone page for `doc`: { sections, style (for <head>), top (the bar and the note, before
 * <main>, hidden until the script runs), end (the sections as a JSON data block), script }. Every < in the JSON is
 * written as the escape u003c, so no id can close the data block.
 */
export function progressParts(doc) {
  const sections = progressSections(doc);
  const total = sections.reduce((n, s) => n + s[1], 0);
  const json = JSON.stringify(sections).replace(/</g, '\\u003c');
  const top = `<div class="pd-progress" id="pd-progress" hidden>
<div class="pd-progress-bar" id="pd-progress-bar" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div>
<div class="pd-progress-left" id="pd-progress-left">${total} min left</div>
</div>`;
  return { sections, style: STYLE, top, end: `<script type="application/json" id="pd-progress-sections">${json}</script>`, script: PROGRESS_SCRIPT };
}
