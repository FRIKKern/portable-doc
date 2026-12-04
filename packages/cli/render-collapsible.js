// SPDX-License-Identifier: Apache-2.0
// render --standalone --collapsible <level>: each top-level section at that heading level, from its heading to the next
// heading as high, folds into a <details> with the heading (and its id) in its <summary>, so long reference pages and
// FAQs scan by heading. Expand all and Collapse all sit above the first section; a small fixed script, which holds no doc
// text, opens a closed section when the address's #anchor or a clicked link points inside it, and before print.
// With scripts off the details still open and close; the buttons stay hidden.

import { isHeading, levelOf } from './block-walk.js';

/** The level meta.collapsible asks for: 1 to 6, a whole number or digit string; undefined when unset, null when something else. */
export function metaLevel(doc) {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.collapsible : undefined;
  if (raw === undefined) return undefined;
  const n = typeof raw === 'string' && /^[1-6]$/.test(raw) ? Number(raw) : raw;
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : null;
}

/**
 * renderHtml's blockAttributes for `doc`: each top-level heading at `level` is marked open (a section starts),
 * each higher one close (a section ends there, none starts). Nested headings are other objects, so never marked.
 */
export function foldMarks(doc, level) {
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [];
  const marks = new Map();
  for (const b of blocks) {
    if (b === null || typeof b !== 'object' || !isHeading(b)) continue;
    const at = levelOf(b);
    if (at <= level) marks.set(b, at === level ? 'open' : 'close');
  }
  return (block) => (marks.has(block) ? { 'data-pd-fold': marks.get(block) } : undefined);
}

// Doc text is escaped by the renderer, so a marked heading's tag, attributes and </hN> are the renderer's own.
const MARKED = /<h([1-6]) data-pd-fold="(open|close)"([^>]*)>([\s\S]*?)<\/h\1>/g;

// Hidden until the script shows it, so with scripts off there are no buttons that do nothing.
const BUTTONS = '<div class="pd-fold-all" id="pd-fold-all" hidden><button type="button" data-pd-all="open">Expand all</button> <button type="button" data-pd-all="close">Collapse all</button></div>\n';

/**
 * The rendered body (renderHtml's html, rendered with foldMarks) with each marked section in a <details>, closed
 * unless `open`, and the buttons before the first one. A body with no marked heading comes back as it was.
 */
export function fold(html, { open = false } = {}) {
  let inside = false;
  let first = true;
  const out = html.replace(MARKED, (_, tag, kind, attrs, inner) => {
    const heading = `<h${tag}${attrs}>${inner}</h${tag}>`;
    const close = inside ? '</details>\n' : '';
    inside = kind === 'open';
    if (!inside) return `${close}${heading}`;
    const buttons = first ? BUTTONS : '';
    first = false;
    return `${close}${buttons}<details class="pd-fold"${open ? ' open' : ''}><summary>${heading}</summary>\n`;
  });
  if (!inside) return out;
  // The last section runs to the end of the doc: it closes before the paper surface's own </div>.
  const end = out.lastIndexOf('</div>');
  return `${out.slice(0, end)}</details>\n${out.slice(end)}`;
}

export const FOLD_STYLE = `<style>
details.pd-fold > summary { cursor: pointer; }
details.pd-fold > summary > :is(h1, h2, h3, h4, h5, h6) { display: inline; }
.pd-fold-all { display: flex; gap: .5rem; margin: 0 0 1rem; }
.pd-fold-all[hidden] { display: none; }
@media print { .pd-fold-all { display: none !important; } details.pd-fold > summary { list-style: none; } details.pd-fold > summary::-webkit-details-marker { display: none; } }
@media print { details.pd-fold::details-content { content-visibility: visible; display: block; } }
</style>`;

// A #anchor or a link to a heading inside a closed section opens it (and any it sits in); print opens all, then
// puts each back; the buttons open or close every section.
export const FOLD_SCRIPT = `(() => {
const folds = () => [...document.querySelectorAll('details.pd-fold')];
const reveal = (href) => {
  let id;
  try {
    id = decodeURIComponent(href.replace(/^#/, ''));
  } catch {
    return null;
  }
  const at = id ? document.getElementById(id) : null;
  if (!at) return null;
  for (let d = at.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  return at;
};
const fromHash = () => {
  const at = reveal(location.hash);
  if (at) at.scrollIntoView({ block: 'start' });
};
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
  if (a) reveal(a.getAttribute('href'));
});
addEventListener('hashchange', fromHash);
let was = [];
addEventListener('beforeprint', () => {
  was = folds().map((d) => d.open);
  for (const d of folds()) d.open = true;
});
addEventListener('afterprint', () => folds().forEach((d, i) => { if (i < was.length) d.open = was[i]; }));
const bar = document.getElementById('pd-fold-all');
if (bar) {
  for (const b of bar.querySelectorAll('button')) b.addEventListener('click', () => { for (const d of folds()) d.open = b.dataset.pdAll === 'open'; });
  bar.hidden = false;
}
fromHash();
})();
`;
if (/<\/script|<!--/i.test(FOLD_SCRIPT)) throw new Error('the fold script would close its <script> element');
