// SPDX-License-Identifier: Apache-2.0
// A doc as a slide deck, for `portable-doc render --format slides` and examples/slides: each heading at
// the slide level or higher starts a slide holding it and the blocks after it; blocks before the first
// make a title slide. One offline page: paper-surface.css and a small key script inline, a CSP that
// allows only them (the script by its hash), the slide number in the URL hash, a slide per printed page.

import crypto from 'node:crypto';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';

/** More words than this on one slide and it overflows the screen; the slide is kept whole and named. */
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
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@page{size:landscape;margin:0}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page;break-inside:avoid}}`;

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

// As render --standalone's policy: only the key script runs (by its hash), inline styles apply, and
// the page loads nothing but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const words = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null), the ones
 * over SLIDE_WORDS as `overflow`, and one HTML page. `level` (1 to 6) is the heading level that starts
 * a slide, a higher heading too; by default the doc's top level. `blocks` goes to the renderer.
 */
export function deck(doc, { css = '', level, title, blocks: kinds } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const top = level ?? heads.reduce((m, i) => Math.min(m, levelOf(blocks[i])), Infinity);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const options = kinds ? { blocks: kinds } : {};
  const cut = (from, to) => blocks.slice(from, to === undefined ? blocks.length : to);
  const slides = starts.map((from, k) => {
    const a = anchors.length === starts.length ? anchors[k] : null;
    const part = cut(from, starts[k + 1]);
    return { anchor: a?.id || `slide-${k + 1}`, text: a ? a.text.trim() : '', html: renderPortableDocument(part, options), words: words(part) };
  });
  const before = cut(0, starts.length ? starts[0] : undefined);
  if (before.length) slides.unshift({ anchor: null, text: '', html: renderPortableDocument(before, options), words: words(before) });
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const name = own || title || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const overflow = slides.flatMap((s, i) => (s.words > SLIDE_WORDS ? [{ number: i + 1, ...s }] : []));
  const heading = (s) => (s.anchor === null && own ? `<h1>${escapeHtml(own)}</h1>\n` : '');
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${heading(s)}${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${dir}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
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
  return { slides, overflow, html };
}

/** The stderr line for a slide over SLIDE_WORDS: kept whole, named by its number, heading and words. */
export const overflowLine = (s) =>
  `slide ${s.number}${s.text ? ` "${shown(s.text)}"` : s.anchor === null ? ' (title)' : ''} has ${s.words} words, more than ${SLIDE_WORDS} fit on a screen; it is kept whole, so split it under another heading`;
