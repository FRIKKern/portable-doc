// SPDX-License-Identifier: Apache-2.0
// A doc as a deck of slides in one offline HTML file, for `portable-doc render --format slides` and
// examples/slides. Each heading at the slide level starts a slide holding it and the blocks under it;
// blocks before the first one make a title slide. The paper-surface CSS and one small script are
// inline, and a Content-Security-Policy lets only that script run, by its hash. Arrow keys, space and
// Page Up/Down move, Home and End jump, the slide number is the URL hash, and print gives a slide a page.

import crypto from 'node:crypto';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';

/** Words past which a slide likely overflows one screen; it is kept whole and named on stderr. */
export const SLIDE_WORDS = 150;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const heading = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);
const wordCount = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;

const STYLE = `html,body{margin:0}
body{background:Canvas;color:CanvasText}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:100vh;break-after:page;break-inside:auto}.slide:last-child{break-after:auto}}`;

const SCRIPT = `(()=>{const d=matchMedia('(prefers-color-scheme: dark)')
const t=()=>{document.documentElement.dataset.theme=d.matches?'dark':'light'};t();d.addEventListener('change',t)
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

// Only the script above runs; styles are inline; the doc's own media may load, nothing else.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides and one HTML page: { slides, html }. Each slide is { anchor, text, html, words }
 * (the title slide's anchor is null). A slide starts at each heading of `headingLevel` or higher,
 * by default the doc's top heading level. `blocks` are renderers passed to renderPortableDocument;
 * `title` is the page title when the doc has no title and no slide heading has words.
 */
export function deck(doc, { css, headingLevel, blocks: renderers, title: fallback } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (heading(b) ? [i] : []));
  const level = headingLevel ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= level);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const render = (part) => renderPortableDocument(part, renderers ? { blocks: renderers } : {});
  const slides = starts.map((start, k) => {
    let anchor = named ? anchors[k].id : '';
    if (!anchor || blocks.some((b, j) => j !== start && b?.id === anchor)) anchor = `slide-${k + 1}`;
    const part = blocks.slice(start, starts[k + 1] ?? blocks.length);
    return { anchor, text: named ? anchors[k].text.trim() : '', html: render(part), words: wordCount(part) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  if (before.length) slides.unshift({ anchor: null, text: docTitle, html: render(before), words: wordCount(before) });
  const title = docTitle || slides.find((s) => s.text)?.text || fallback || 'PortableDoc slides';
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.anchor === null && docTitle ? `<h1>${escapeHtml(docTitle)}</h1>` : ''}${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${escapeHtml(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>
${String(css ?? '').replace(/<\/(style)/gi, '<\\/$1')}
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

/** The stderr line for a slide over SLIDE_WORDS, kept whole rather than cut; null when it fits. */
export const overflowLine = (name, slide, i) =>
  slide.words > SLIDE_WORDS ? `${name}: slide ${i + 1}${slide.text ? ` "${shown(slide.text)}"` : ''} holds ${slide.words} words, over ${SLIDE_WORDS}; it may not fit one screen, kept whole\n` : null;
