// SPDX-License-Identifier: Apache-2.0
// A doc as an offline HTML deck: `portable-doc render --format slides`, and examples/slides.
// Each heading at the slide level (the doc's top level unless given) or higher starts a slide that
// holds it and the blocks up to the next one; blocks before the first make a title slide. One file:
// the stylesheet and a small key script inline, a Content-Security-Policy that lets only that script
// (by its hash) and inline styles in, the slide number in the URL hash, and a slide per printed page.

import crypto from 'node:crypto';
import { pageLang } from './page-lang.js';

/** A slide with more words than this may not fit one screen; render names it on stderr. */
export const SLIDE_WORDS = 150;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// The section option's levelOf: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

const STYLE = `html,body{margin:0}
body{background:Canvas;color:CanvasText}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:auto;height:auto;break-after:page}}`;

// Light or dark as the reader's system asks, then the keys: arrows, space, Page Up and Down move,
// Home and End jump; the slide shown is the URL hash (#3), so a link opens that slide.
const SCRIPT = `(()=>{const d=matchMedia('(prefers-color-scheme: dark)'),t=()=>{document.documentElement.dataset.theme=d.matches?'dark':'light'};t();d.addEventListener('change',t)
const s=[...document.querySelectorAll('.slide')];if(!s.length)return
document.documentElement.classList.add('js')
const at=()=>Math.min(Math.max((parseInt(location.hash.slice(1),10)||1)-1,0),s.length-1)
const show=()=>{const i=at();s.forEach((e,k)=>e.classList.toggle('on',k===i))}
const go=(i)=>{location.hash='#'+(Math.min(Math.max(i,0),s.length-1)+1)}
addEventListener('hashchange',show)
addEventListener('keydown',(e)=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const k=e.key
const next=k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||(k===' '&&!e.shiftKey)
const back=k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'||(k===' '&&e.shiftKey)
if(next||back||k==='Home'||k==='End'){e.preventDefault();go(next?at()+1:back?at()-1:k==='Home'?0:s.length-1)}})
show()})()`;

/** The page's policy: only SCRIPT runs, by its hash; inline styles apply; nothing loads but the doc's own media. */
export const slidesPolicy = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const words = (html) => html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML page.
 * `react` is @portable-doc/react; `css` its paper-surface.css; `level` the heading level that starts a slide
 * (with every higher one); `options` go to renderPortableDocument (custom blocks).
 */
export function slideDeck(doc, { react, css = '', level, options = {} }) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const cut = level ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= cut);
  const anchors = react.headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const slides = starts.map((i, k) => {
    let anchor = named ? anchors[k].id : '';
    if (!anchor || blocks.some((b, j) => j !== i && b?.id === anchor)) anchor = `slide-${k + 1}`;
    const html = react.renderPortableDocument(blocks.slice(i, starts[k + 1] ?? blocks.length), options);
    return { anchor, text: named ? anchors[k].text.trim() : '', html, words: words(html) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  if (before.length) {
    const html = react.renderPortableDocument(before, options);
    slides.unshift({ anchor: null, text: docTitle, html, words: words(html) });
  }
  const title = docTitle || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const esc = react.escapeHtml;
  const body = slides.map((s) => {
    const head = s.anchor === null && docTitle ? `<h1>${esc(docTitle)}</h1>` : '';
    return `<section class="slide"><div class="bp-paper-surface">${head}${s.html}</div></section>`;
  });
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${slidesPolicy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>
${String(css).replace(/<\/style/gi, '<\\/style')}
${STYLE}
</style>
</head>
<body>
${body.join('\n')}
<script>${SCRIPT}</script>
</body>
</html>
`;
  return { slides, html };
}
