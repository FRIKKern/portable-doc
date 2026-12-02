// SPDX-License-Identifier: Apache-2.0
// A doc as a talk: one offline HTML deck, a slide per top-level heading (the heading and the blocks
// under it), blocks before the first one a title slide. render --format slides writes it; the slides
// example builds its deck here too. The renderer comes in as `react`, so the CLI loads without it.

import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';

/** A slide with more words than this likely overflows the screen; render says so on stderr. */
export const SLIDE_WORDS = 150;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// h1..h6 by name, else a whole number 1 to 6, else 2, as the section option reads it.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const wordsIn = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@page{size:landscape;margin:0}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page;page-break-after:always}}`;

const SCRIPT = `(()=>{const s=[...document.querySelectorAll('.slide')];if(!s.length)return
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

/** The page's policy: only the deck's own script runs (by its hash), inline styles apply, nothing loads but the doc's media. */
export const slidesPolicy = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, words, html } each; the title slide's anchor is null) and one HTML page.
 * `react` gives renderPortableDocument and headingAnchors; `blocks` is the renderer's block option;
 * `headingLevel` (1 to 6) makes every heading that level or above start a slide, else the doc's top level does.
 */
export function deck(doc, { react, css = '', blocks: renderers, headingLevel, title: fallback = 'Portable Doc' }) {
  const render = (list) => react.renderPortableDocument(list, renderers ? { blocks: renderers } : {});
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const level = headingLevel ?? heads.reduce((m, i) => Math.min(m, levelOf(blocks[i])), 6);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= level);
  const anchors = react.headingAnchors(starts.map((i) => blocks[i]));
  const whole = anchors.length === starts.length;
  // A slide is its heading and the blocks up to the next slide's heading, as the section option cuts it.
  const slides = starts.map((i, k) => {
    let anchor = whole ? anchors[k].id : '';
    if (!anchor || blocks.some((b, j) => j !== i && b?.id === anchor)) anchor = `slide-${k + 1}`;
    const part = blocks.slice(i, k + 1 < starts.length ? starts[k + 1] : blocks.length);
    return { anchor, text: whole ? anchors[k].text.trim() : '', words: wordsIn(part), html: render(part) };
  });
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length || docTitle) slides.unshift({ anchor: null, text: docTitle, words: wordsIn(before), html: render(before) });
  const title = docTitle || slides.find((s) => s.text)?.text || fallback;
  const lead = docTitle ? render([{ type: 'heading', level: 1, text: docTitle }]) : '';
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.anchor === null ? lead : ''}${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${slidesPolicy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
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
  return { slides, html };
}

/** stderr lines for each slide over SLIDE_WORDS words: it is kept whole, not cut. */
export const overflowLines = (name, slides) =>
  slides.flatMap((s, i) =>
    s.words > SLIDE_WORDS ? [`${name}: slide ${i + 1}${s.text ? ` "${shown(s.text)}"` : ''} holds ${s.words} words, more than fit a screen (${SLIDE_WORDS}); it is kept whole, split it to fit\n`] : [],
  );
