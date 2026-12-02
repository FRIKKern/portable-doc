// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format slides`: a doc as one offline HTML deck. Each heading at the slide
// level (the top level present, or --heading-level n and above) starts a slide holding it and the
// blocks up to the next; blocks before the first make a title slide under the doc's title. The
// paper-surface CSS and a small key script are inline, the script allowed by its hash alone.
// Imported only when slides are asked for, after the renderer is known to be built.
import crypto from 'node:crypto';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { wordCount } from './doc-stats.js';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';

/** Words a slide holds before the CLI warns that it may not fit one screen. */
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

const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{@page{size:landscape;margin:0}.slide{display:flex!important;min-height:auto;height:100vh;break-after:page;page-break-after:always}}`;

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

// As render --standalone's policy: only the key script runs (by its hash), inline styles apply, and
// the page loads nothing but the doc's own media.
export const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one
 * HTML page. `level` (1 to 6) makes every heading at it or above start a slide, else the top level
 * present does; `blocks` is the renderer's blocks option.
 */
export function deck(doc, { css, level, blocks: custom } = {}) {
  const blocks = blocksOf(doc);
  const render = (list) => renderPortableDocument(list, custom ? { blocks: custom } : {});
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  const cut = level ?? heads.reduce((min, i) => Math.min(min, levelOf(blocks[i])), Infinity);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= cut);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const named = anchors.length === starts.length;
  const slides = starts.map((at, k) => {
    const part = blocks.slice(at, starts[k + 1] ?? blocks.length);
    return { anchor: (named && anchors[k].id) || `slide-${k + 1}`, text: named ? anchors[k].text.trim() : '', html: render(part), words: wordCount(toPlainText(part)) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length) slides.unshift({ anchor: null, text: '', html: render(before), words: wordCount(toPlainText(before)) });
  const docTitle = typeof doc?.title === 'string' ? doc.title.trim() : '';
  const title = docTitle || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const body = slides.map(
    (s) => `<section class="slide"><div class="bp-paper-surface">${s.anchor === null && docTitle ? `<h1>${escapeHtml(docTitle)}</h1>` : ''}${s.html}</div></section>`,
  );
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${dir}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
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

/** Each slide over SLIDE_WORDS, as one stderr line naming it by number, heading and word count. */
export const longSlides = (name, slides) =>
  slides.flatMap((s, i) =>
    s.words > SLIDE_WORDS ? [`${name}: slide ${i + 1}${s.text ? ` "${shown(s.text)}"` : ' (title)'} has ${s.words} words, over the ${SLIDE_WORDS} a screen holds; it is kept whole, so shorten or split it\n`] : [],
  );
