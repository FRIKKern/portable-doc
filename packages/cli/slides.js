// SPDX-License-Identifier: Apache-2.0
// A doc as a talk: one offline HTML deck, `portable-doc render --format slides` and the slides example.
// Each heading at the slide level or higher (the doc's top level unless given) starts a slide holding it
// and the blocks up to the next; blocks before the first, and the doc's title, make a title slide. The
// renderer is passed in, so the CLI loads it only when asked and the example passes its own import.
import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// The section option's levelOf: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** More words than this on one slide likely run off the screen; the slide is kept whole and named. */
export const SLIDE_WORDS = 150;

const STYLE = `html,body{margin:0;background:Canvas;color:CanvasText}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@page{size:landscape;margin:0}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page;break-inside:avoid}}`;

// The deck's one script: follow the reader's light or dark setting, and move by key or by the URL hash.
export const SLIDES_SCRIPT = `(()=>{const d=matchMedia('(prefers-color-scheme: dark)')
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

// Only the deck's script runs (by its hash); inline styles apply; nothing loads but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SLIDES_SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The doc as slides and one HTML page: { slides, html, long }. Each slide is { anchor, text, html,
 * words } (the title slide's anchor is null); `long` lists the slides over SLIDE_WORDS words as
 * { number, text, words }. `react` is @portable-doc/react (renderPortableDocument, headingAnchors);
 * `options` go to renderPortableDocument; `level` (1 to 6) is the lowest heading level that starts a slide.
 */
export function deck(doc, { react, css = '', options = {}, level } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const top = level ?? heads.reduce((m, i) => Math.min(m, levelOf(blocks[i])), Infinity);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = react.headingAnchors(starts.map((i) => blocks[i]));
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const slides = starts.map((i, k) => {
    let anchor = anchors.length === starts.length ? anchors[k].id : '';
    if (!anchor || blocks.some((b, j) => j !== i && b?.id === anchor)) anchor = `slide-${k + 1}`;
    const text = anchors.length === starts.length ? anchors[k].text.trim() : '';
    return { anchor, text, blocks: blocks.slice(i, k + 1 < starts.length ? starts[k + 1] : blocks.length) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length || (docTitle && blocks.length)) slides.unshift({ anchor: null, text: docTitle, blocks: before });
  for (const s of slides) {
    s.html = s.blocks.length ? react.renderPortableDocument(s.blocks, options) : '';
    s.words = toPlainText(s.blocks).split(/\s+/).filter(Boolean).length;
    delete s.blocks;
  }
  const title = docTitle || slides.find((s) => s.text)?.text || 'Portable Doc slides';
  const body = slides.map((s, k) => {
    const head = k === 0 && s.anchor === null && docTitle ? `<h1 class="slide-title">${esc(docTitle)}</h1>\n` : '';
    return `<section class="slide"><div class="bp-paper-surface">${head}${s.html}</div></section>`;
  });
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
<script>${SLIDES_SCRIPT}</script>
</body>
</html>
`;
  const long = slides.flatMap((s, k) => (s.words > SLIDE_WORDS ? [{ number: k + 1, text: s.text, words: s.words }] : []));
  return { slides, html, long };
}
