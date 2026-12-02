// SPDX-License-Identifier: Apache-2.0
// A doc as a talk: `render --format slides` and examples/slides both call deck(doc). Each heading of
// the top level (or of --heading-level n and above) starts a slide holding it and the blocks under it;
// blocks before the first heading make a title slide under the doc's title. One offline page: the
// paper-surface CSS and a small key script inline, a Content-Security-Policy that runs only that
// script (by its hash), the slide number in the URL hash, and a slide per printed page.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { pageLang } from './page-lang.js';

/** About as many words as one screen shows at a readable size; a slide over it gets a notice, never a cut. */
export const MAX_WORDS = 150;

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
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column}
.slide>div{margin-top:auto;margin-bottom:auto}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page}.slide:last-child{break-after:auto}}`;

export const SCRIPT = `(()=>{const s=[...document.querySelectorAll('.slide')];if(!s.length)return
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

// As render --standalone's policy: only the key script runs (by its hash), inline styles apply, and the
// page loads nothing but the doc's own media.
export const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const wordsIn = (html) => html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, words, html } each; the title slide's anchor is null) and one HTML page.
 * `headingLevel` (1 to 6) makes each heading of that level or higher start a slide; the doc's top level when not given.
 * `blocks` is passed to renderPortableDocument (the CLI's field and embed blocks).
 */
export function deck(doc, { css = readCss(), headingLevel, blocks: renderers } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const level = headingLevel ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= level);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const render = (part) => renderPortableDocument(part, renderers ? { blocks: renderers } : {});
  const slides = starts.map((from, k) => {
    const named = anchors.length === starts.length ? anchors[k] : null;
    const html = render(blocks.slice(from, starts[k + 1] ?? blocks.length));
    return { anchor: named?.id || `slide-${k + 1}`, text: named ? named.text.trim() : '', words: wordsIn(html), html };
  });
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length) {
    const html = render(before);
    slides.unshift({ anchor: null, text: own, words: wordsIn(html), html });
  }
  const title = own || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const body = slides.map((s) => {
    const heading = s.anchor === null && own ? `<h1>${escapeHtml(own)}</h1>` : '';
    return `<section class="slide"><div class="bp-paper-surface">${heading}${s.html}</div></section>`;
  });
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${escapeHtml(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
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

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
}
