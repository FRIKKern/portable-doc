// SPDX-License-Identifier: Apache-2.0
// A doc as a slide deck, for `portable-doc render --format slides` and examples/slides: each heading
// of the top level (or of --heading-level n and higher) starts a slide holding it and the blocks up to
// the next; blocks before the first heading make a title slide under the doc's title. One HTML file:
// paper-surface.css and a small script inline, a Content-Security-Policy that runs only that script
// (by its hash), the slide number in the URL hash, and a slide per printed page.

import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

/** A slide holding more words than this may not fit the screen; render names it on stderr. */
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
const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;
const wordsIn = (blocks) => wordCount(toPlainText(blocks));

const STYLE = `html,body{margin:0}
body{background:Canvas;color:CanvasText}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;break-after:page}.slide:last-child{break-after:auto}}`;

// Follows the reader's light or dark setting, then shows the slide the hash names and moves on keys.
const SCRIPT = `(()=>{const d=matchMedia('(prefers-color-scheme: dark)'),r=document.documentElement
const t=()=>{r.dataset.theme=d.matches?'dark':'light'};t();d.addEventListener('change',t)
const s=[...document.querySelectorAll('.slide')];if(!s.length)return
r.classList.add('js')
const at=()=>Math.min(Math.max((parseInt(location.hash.slice(1),10)||1)-1,0),s.length-1)
const show=()=>{const i=at();s.forEach((e,k)=>e.classList.toggle('on',k===i))}
const go=(i)=>{location.hash='#'+(Math.min(Math.max(i,0),s.length-1)+1)}
addEventListener('hashchange',show)
addEventListener('keydown',(e)=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const k=e.key
const next=k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||(k===' '&&!e.shiftKey)
const back=k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'||(k===' '&&e.shiftKey)
if(next||back||k==='Home'||k==='End'){e.preventDefault();go(next?at()+1:back?at()-1:k==='Home'?0:s.length-1)}})
show()})()`;

// As render --standalone's policy: only the deck's script runs (by its hash), inline styles apply,
// and the page loads nothing but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML page.
 * `react` is @portable-doc/react (renderPortableDocument, headingAnchors, escapeHtml), `blocks` its custom
 * block renderers, `css` the paper-surface stylesheet, `headingLevel` the lowest heading level that starts a slide.
 */
export function deck(doc, { react, blocks: custom, css = '', headingLevel } = {}) {
  const { escapeHtml, headingAnchors, renderPortableDocument } = react;
  const render = (bs) => renderPortableDocument(bs, custom ? { blocks: custom } : {});
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const top = headingLevel ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const slides = starts.map((i, k) => {
    const cut = blocks.slice(i, k + 1 < starts.length ? starts[k + 1] : blocks.length);
    return { anchor: (named && anchors[k].id) || `slide-${k + 1}`, text: named ? anchors[k].text.trim() : '', html: render(cut), words: wordsIn(cut) };
  });
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length) slides.unshift({ anchor: null, text: docTitle, html: render(before), words: wordsIn(before) + wordCount(docTitle) });
  const title = docTitle || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const body = slides.map((s) => {
    const head = s.anchor === null && docTitle ? `<h1>${escapeHtml(docTitle)}</h1>` : '';
    return `<section class="slide"><div class="bp-paper-surface">${head}${s.html}</div></section>`;
  });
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
