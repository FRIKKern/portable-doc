// SPDX-License-Identifier: Apache-2.0
// render --standalone --collapsible <level>: each top-level section at that heading level, from its heading to the
// next heading as high, folds in <details><summary>, the heading (and its id) inside the summary. The details work
// with scripts off; one fixed inline script, holding no doc text, adds Expand all and Collapse all, opens the
// section a #anchor or a link names, and opens every section to print, as the print sheet does where it can.

import crypto from 'node:crypto';
import { isHeading, levelOf } from './block-walk.js';

const ATTR = 'data-pd-fold';
// Which top-level headings the renderer marks: the level's own (they open a section) and higher ones (they end it).
const TOP = Symbol('fold heading');

const isBlock = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string';

/** The level the page folds at: --collapsible's number, else meta.collapsible when it is 1 to 6, else null. */
export function foldLevel(doc, flag) {
  if (flag !== undefined) return flag;
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.collapsible : undefined;
  const n = typeof raw === 'string' && /^[1-6]$/.test(raw.trim()) ? Number(raw) : raw;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : null;
}

/**
 * The doc with its top-level headings at `level` or higher copied with a mark, and the renderer's blockAttributes
 * that writes it on their root element: a random token, so no text the doc holds can pass for one.
 */
export function foldMarks(doc, level) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const token = crypto.randomBytes(8).toString('hex');
  const marked = blocks.map((b) => (isBlock(b) && isHeading(b) && levelOf(b) <= level ? { ...b, [TOP]: levelOf(b) === level ? 'open' : 'end' } : b));
  const attributes = (b) => (b && Object.hasOwn(b, TOP) ? { [ATTR]: `${token}-${b[TOP]}` } : undefined);
  return { doc: Array.isArray(doc) ? marked : { ...doc, blocks: marked }, attributes, token };
}

const BAR = `<div class="pd-fold-all" id="pd-fold-all" hidden><button type="button" data-pd-fold-all="open">Expand all</button> <button type="button" data-pd-fold-all="close">Collapse all</button></div>`;

/** The rendered page body with each marked section folded; the marks are gone. The bar goes before the first section. */
export function foldHtml(html, { token, open = false }) {
  const mark = new RegExp(`<(h[1-6]) ${ATTR}="${token}-(open|end)"`, 'g');
  const last = html.lastIndexOf('</div>');
  let out = '';
  let from = 0;
  let inside = false;
  let bar = false;
  for (const m of html.matchAll(mark)) {
    out += html.slice(from, m.index);
    if (inside) out += '</details>\n';
    inside = m[2] === 'open';
    if (!inside) {
      out += `<${m[1]}`;
      from = m.index + m[0].length;
      continue;
    }
    const close = `</${m[1]}>`;
    const end = html.indexOf(close, m.index) + close.length;
    if (!bar) out += `${BAR}\n`;
    bar = true;
    out += `<details class="pd-fold"${open ? ' open' : ''}><summary><${m[1]}${html.slice(m.index + m[0].length, end)}</summary>\n`;
    from = end;
  }
  if (inside) return `${out}${html.slice(from, last)}</details>\n${html.slice(last)}`;
  return out + html.slice(from);
}

export const FOLD_STYLE = `<style>
.pd-fold > summary { cursor: pointer; }
.pd-fold > summary > :is(h1, h2, h3, h4, h5, h6) { display: inline; }
.pd-fold-all { display: flex; gap: 0.5rem; justify-content: flex-end; margin: 0 0 1rem; }
.pd-fold-all[hidden] { display: none; }
@media print {
  .pd-fold-all { display: none; }
  .pd-fold > summary { list-style: none; }
  .pd-fold::details-content { content-visibility: visible; display: block; }
}
</style>`;

// Fixed: no doc text. In a block, so its names never meet another page script's.
export const FOLD_SCRIPT = `{
const folds = () => document.querySelectorAll('details');
const bar = document.getElementById('pd-fold-all');
if (bar) {
  bar.hidden = false;
  for (const b of bar.querySelectorAll('button')) b.addEventListener('click', () => { for (const d of document.querySelectorAll('details.pd-fold')) d.open = b.dataset.pdFoldAll === 'open'; });
}
const reveal = (id, scroll) => {
  const el = id ? document.getElementById(id) : null;
  if (!el) return;
  for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  if (scroll) el.scrollIntoView();
};
const named = (hash) => { try { return decodeURIComponent(hash.slice(1)); } catch { return ''; } };
addEventListener('hashchange', () => reveal(named(location.hash), true));
reveal(named(location.hash), true);
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
  if (a) reveal(named(a.getAttribute('href')), false);
});
let shut = [];
addEventListener('beforeprint', () => { shut = [...folds()].filter((d) => !d.open); for (const d of shut) d.open = true; });
addEventListener('afterprint', () => { for (const d of shut) d.open = false; shut = []; });
}`;
