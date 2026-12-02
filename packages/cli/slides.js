// SPDX-License-Identifier: Apache-2.0
// A doc as a slide deck, for `portable-doc render --format slides` and examples/slides: each heading at or
// above the start level begins a slide holding it and the blocks under it; blocks before the first make a
// title slide under the doc's title. One offline page: paper-surface.css and the key script inline, a
// Content-Security-Policy that lets only that script run (by its hash), the slide number in the URL hash,
// and one slide per printed page. Loads @portable-doc/react, so import it only once the renderer is built.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { pageLang } from './page-lang.js';

/** About as many words as one slide shows; a slide with more is kept whole and named in `notices`. */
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
// The words a reader sees in a slide's markup: tags and entities out, then each run holding a letter or digit.
const wordsIn = (html) => html.replace(/<[^>]*>|&[#\w]+;/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@page{size:landscape}
@media print{.slide{display:flex!important;min-height:0;break-after:page}.slide:last-child{break-after:auto}}`;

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

// Only the key script runs (by its hash), inline styles apply, and the page loads nothing but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null), one HTML page,
 * and a notice per slide over `maxWords`. `headingLevel` (1 to 6): a heading at that level or above starts a
 * slide; by default the doc's highest. `blocks`: renderers passed to renderPortableDocument. `fallbackTitle`:
 * the page title when the doc has no title and no slide heading text.
 */
export function deck(doc, { css = readCss(), headingLevel, blocks: renderers, maxWords = SLIDE_WORDS, fallbackTitle = 'PortableDoc slides' } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const level = headingLevel ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= level);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const render = (part) => renderPortableDocument(part, renderers ? { blocks: renderers } : {});
  const slides = starts.map((from, k) => ({
    anchor: (named && anchors[k].id) || `slide-${k + 1}`,
    text: named ? anchors[k].text.trim() : '',
    html: render(blocks.slice(from, starts[k + 1] ?? blocks.length)),
  }));
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length) slides.unshift({ anchor: null, text: '', html: render(before) });
  for (const s of slides) s.words = wordsIn(s.html);
  const notices = slides.flatMap((s, i) =>
    s.words > maxWords ? [`slide ${i + 1}${s.anchor === null ? ', the title slide,' : ` "${s.text || s.anchor}"`} holds ${s.words} words, more than a slide shows (about ${maxWords}); it is kept whole, not cut`] : [],
  );
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const title = docTitle || slides.find((s) => s.text)?.text || fallbackTitle;
  const { lang = 'en', dir } = pageLang(doc);
  const body = slides.map((s) => {
    const heading = s.anchor === null && docTitle ? `<h1>${escapeHtml(docTitle)}</h1>` : '';
    return `<section class="slide"><div class="bp-paper-surface">${heading}${s.html}</div></section>`;
  });
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${escapeHtml(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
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
  return { slides, html, notices };
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
}
