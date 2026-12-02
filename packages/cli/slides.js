// SPDX-License-Identifier: Apache-2.0
// `render --format slides`: a doc as one offline HTML deck. Each heading at the slide level (the
// doc's top level, or --heading-level n and above) starts a slide holding it and the blocks under
// it; blocks before the first make a title slide. Arrow keys, space and Page Up/Down move, Home
// and End jump, the slide number sits in the URL hash, and print gives a slide per page.
// examples/slides runs the same deck(). It loads @portable-doc/react, so import it only once
// shared.js's htmlMissing() is null.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { escapeAttr, escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

/** A slide with more words than this likely runs past one screen; render names it on stderr. */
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
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page}}`;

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

// As render --standalone's policy: only the one inline script runs (by its hash), inline styles
// apply, and the page loads nothing but the doc's own media.
export const SLIDES_POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const words = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one
 * HTML page. `headingLevel` (1 to 6): headings at it or above start slides; the doc's top level
 * when not given. `blocks`: custom block renderers, as renderPortableDocument takes them.
 * `long`: the slides over MAX_WORDS, as { number, text, words }.
 */
export function deck(doc, { css = readCss(), headingLevel, blocks: renderers } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const level = headingLevel ?? Math.min(...heads.map((i) => levelOf(blocks[i])));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= level);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const options = renderers ? { blocks: renderers } : {};
  // A slide is a heading and the blocks after it up to the next start: the section option's cut
  // when every start is at the top level.
  const slides = starts.map((i, k) => {
    let id = anchors.length === starts.length ? anchors[k].id : '';
    if (!id || blocks.some((b, j) => j !== i && b?.id === id)) id = `slide-${k + 1}`;
    const part = blocks.slice(i, starts[k + 1] ?? blocks.length);
    return { anchor: id, text: anchors.length === starts.length ? anchors[k].text.trim() : '', html: renderPortableDocument(part, options), words: words(part) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  const title =
    (typeof doc?.title === 'string' && doc.title.trim()) || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  if (before.length) slides.unshift({ anchor: null, text: title, html: renderPortableDocument(before, options), words: words(before) });
  const long = slides.flatMap((s, i) => (s.words > MAX_WORDS ? [{ number: i + 1, text: s.text, words: s.words }] : []));
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeAttr(lang)}"${dir ? ` dir="${escapeAttr(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SLIDES_POLICY}">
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
  return { slides, html, long };
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
}
