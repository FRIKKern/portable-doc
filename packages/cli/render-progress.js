// SPDX-License-Identifier: Apache-2.0
// render --standalone --progress (or meta.progress true): a thin reading progress bar fixed at the top of the page and
// an "N min left" note beside the contents list, or at the top when there is none. The minutes are each top-level
// section's reading time as stats --sections gives it, inline as a JSON data block of [anchor, minutes] rows; the
// script holds no doc text and stores, fetches and sends nothing.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { sectionStats } from './section-stats.js';

// Each section starts at its heading's anchor (the intro at the page's top, null) and ends where the next starts.
// The bar fills with the page's scroll; the note counts the minutes of each section not yet scrolled past.
const SCRIPT = `
const rows = JSON.parse(document.getElementById('pd-progress-data').textContent);
const bar = document.getElementById('pd-progress');
const fill = bar.firstElementChild;
const note = document.getElementById('pd-progress-left');
const nav = document.querySelector('main nav.bp-toc');
if (nav) nav.after(note);
const starts = () => rows.map((r) => {
  const head = r[0] === null ? null : document.getElementById(r[0]);
  return head ? head.getBoundingClientRect().top + scrollY : 0;
});
let tops = starts();
let queued = false;
let said = '';
const draw = () => {
  queued = false;
  const room = document.documentElement.scrollHeight - innerHeight;
  const done = room > 0 ? Math.min(1, Math.max(0, scrollY / room)) : 1;
  fill.style.transform = 'scaleX(' + done + ')';
  bar.setAttribute('aria-valuenow', String(Math.round(done * 100)));
  let left = 0;
  for (let i = 0; i < rows.length; i++) {
    const end = i + 1 < tops.length ? tops[i + 1] : document.documentElement.scrollHeight;
    if (done < 1 && end > scrollY + 1) left += rows[i][1];
  }
  const text = left > 0 ? left + ' min left' : 'End of page';
  if (text !== said) note.textContent = said = text;
};
const queue = () => {
  if (!queued) {
    queued = true;
    requestAnimationFrame(draw);
  }
};
addEventListener('scroll', queue, { passive: true });
addEventListener('resize', () => {
  tops = starts();
  queue();
});
bar.hidden = false;
note.hidden = false;
draw();
`;

/** The page's progress script: one block of its own, so none of its names meets another script's. */
export const PROGRESS_SCRIPT = `{${SCRIPT}}\n`;
if (/<\/script|<!--/i.test(PROGRESS_SCRIPT)) throw new Error('the progress script would close its <script> element');

// The bar eases only for a reader who has not asked for less motion; nothing of it prints.
const STYLE = `<style>
.pd-progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 2; background: transparent; }
.pd-progress > span { display: block; height: 100%; background: Highlight; transform: scaleX(0); transform-origin: 0 50%; }
@media (prefers-reduced-motion: no-preference) { .pd-progress > span { transition: transform .1s linear; } }
.pd-progress-left { max-width: 48rem; margin: 0 auto 1rem; font-size: .875em; color: GrayText; }
main .pd-progress-left { margin: .25rem 0 1rem; }
@media print { .pd-progress, .pd-progress-left { display: none !important; } }
</style>`;

// Hidden until the script shows them, so with scripts off the page shows neither.
const TOP = `<div class="pd-progress" id="pd-progress" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden><span></span></div>
<p class="pd-progress-left" id="pd-progress-left" aria-live="off" hidden></p>`;

/** True when `doc` asks for progress itself: meta.progress is true. */
export const wantsProgress = (doc) => doc?.meta?.progress === true;

/**
 * The progress parts of a standalone page for `doc`: { rows ([anchor or null, minutes] per stats --sections row),
 * style (for <head>), top (the bar and the note, before <main>), end (the rows as a JSON data block), script }.
 * The anchors are the ones headings get with --heading-ids; every < in the JSON is written as the escape u003c.
 */
export function progressParts(doc) {
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [];
  const heads = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) heads.push({ text: toPlainText([b]).replace(/\s+/g, ' ').trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const names = anchors(heads);
  const anchorAt = new Map(heads.map((h, i) => [h.path, names[i]]));
  const rows = sectionStats(blocks).map((s) => [s.heading === null ? null : anchorAt.get(s.path) ?? null, s.minutes]);
  const json = JSON.stringify(rows).replace(/</g, '\\u003c');
  return { rows, style: STYLE, top: TOP, end: `<script type="application/json" id="pd-progress-data">${json}</script>`, script: PROGRESS_SCRIPT };
}
