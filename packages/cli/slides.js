// SPDX-License-Identifier: Apache-2.0
// `render --format slides`: a doc as one offline HTML deck. Each heading at the slide level (the doc's
// top heading level, or --heading-level n) or higher starts a slide holding it and the blocks up to
// the next; blocks before the first make a title slide. paper-surface.css and one small script are
// inline, and the page's Content-Security-Policy runs that script by its hash alone. Arrow keys,
// space and Page Up/Down move, Home and End jump, the slide number is the URL hash, and print gives a
// slide per page. examples/slides builds its deck with deck() too.

import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

/** A slide holding more words than this may not fit its page; render names it on stderr. */
export const SLIDE_WORDS = 120;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
// The section option's levelOf: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wordCount = (blocks) => (toPlainText(blocks).match(/\S+/g) ?? []).length;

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

// As render --standalone's policy: the one script by its hash, inline styles, and the doc's own media.
export const slidesPolicy = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML
 * page. `react` is @portable-doc/react (renderPortableDocument, headingAnchors); `options` go to each
 * render; `level` is the heading level that starts a slide (else the doc's highest); `css` is inlined.
 */
export function deck(doc, { react, css = '', level, options = {}, title: fallback = 'PortableDoc slides' }) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const top = level ?? heads.reduce((m, i) => Math.min(m, levelOf(blocks[i])), 6);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = react.headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const cut = (from, to) => blocks.slice(from, to);
  const slide = (anchor, text, part) => ({ anchor, text, html: react.renderPortableDocument(part, options), words: wordCount(part) });
  const slides = starts.map((i, k) =>
    slide((named && anchors[k].id) || `slide-${k + 1}`, named ? anchors[k].text.trim() : '', cut(i, starts[k + 1] ?? blocks.length)));
  const before = cut(0, starts.length ? starts[0] : blocks.length);
  if (before.length) slides.unshift(slide(null, '', before));
  const title = (typeof doc?.title === 'string' && doc.title.trim()) || slides.find((s) => s.text)?.text || fallback;
  const { lang = 'en', dir } = pageLang(doc);
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.html}</div></section>`);
  const html = `<!doctype html>
<html lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${slidesPolicy}">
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
  return { slides, html };
}
