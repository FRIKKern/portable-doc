// SPDX-License-Identifier: Apache-2.0
// A doc as one offline HTML deck: `portable-doc render --format slides` and examples/slides both use deck().
// Each heading of the slide level (the doc's highest, or --heading-level n) starts a slide holding it and the
// blocks up to the next such heading; blocks before the first make a title slide under the doc's title.
// One inline stylesheet and one inline script (allowed by its hash); keys move, the hash is the slide number,
// and print gives a slide per page.

import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// h1..h6 by name, else a whole number 1 to 6, else 2: the section option's reading.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// More words than this rarely fit one screen; such a slide is kept whole and named on stderr.
export const SLIDE_WORDS = 150;

const STYLE = `html,body{margin:0;background:Canvas;color:CanvasText}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@page{size:landscape}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page;break-inside:avoid}}`;

export const SCRIPT = `(()=>{const m=matchMedia('(prefers-color-scheme: dark)'),t=()=>{document.documentElement.dataset.theme=m.matches?'dark':'light'};t();m.addEventListener('change',t)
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

// As render --standalone's policy: only the deck script runs (by its hash), inline styles apply,
// and the page loads nothing but the doc's own media.
export const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null), one HTML page,
 * and `long`, the slides of more than SLIDE_WORDS words. `react` is @portable-doc/react; `blocks` its
 * custom block renderers; `level` the heading level that starts a slide (default: the doc's highest);
 * `title` the page's <title> when the doc has none of its own.
 */
export function deck(doc, { react, css = '', level, blocks: renderers, title: fallback } = {}) {
  const render = (bs) => react.renderPortableDocument(bs, renderers ? { blocks: renderers } : {});
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const top = level ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  // A heading above the slide level starts one too, so no block falls between slides.
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = react.headingAnchors(starts.map((i) => blocks[i]));
  const whole = anchors.length === starts.length;
  const slides = starts.map((i, k) => {
    const part = blocks.slice(i, starts[k + 1] ?? blocks.length);
    return { anchor: (whole && anchors[k].id) || `slide-${k + 1}`, text: whole ? anchors[k].text.trim() : '', html: render(part), part };
  });
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length || (own && slides.length)) slides.unshift({ anchor: null, text: own, html: render(before), part: before, cover: own });
  for (const s of slides) s.words = toPlainText(s.part).split(/\s+/).filter(Boolean).length + (s.cover ? s.cover.split(/\s+/).length : 0);
  const title = own || fallback || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.cover ? `<h1>${esc(s.cover)}</h1>` : ''}${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>
${String(css).replace(/<\/(style)/gi, '<\\/$1')}
${STYLE}
</style>
</head>
<body>
${body.join('\n')}
<script>${SCRIPT}</script>
</body>
</html>
`;
  const out = slides.map(({ anchor, text, html: h, words }) => ({ anchor, text, html: h, words }));
  return { slides: out, html, long: out.flatMap((s, i) => (s.words > SLIDE_WORDS ? [{ number: i + 1, ...s }] : [])) };
}

/** The stderr line for a slide too long to fit: its number, its heading (or "title slide") and its words. */
export const longLine = (name, s) =>
  `${name}: slide ${s.number} ${s.anchor === null ? '(the title slide)' : `"${s.text || s.anchor}"`} has ${s.words} words, more than about ${SLIDE_WORDS} fit on a screen; it is kept whole, so split it or start slides at a deeper --heading-level`;
