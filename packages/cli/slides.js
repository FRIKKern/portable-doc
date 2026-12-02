// SPDX-License-Identifier: Apache-2.0
// A doc as a slide deck, for `portable-doc render --format slides` and examples/slides. Each heading at the
// slide level (the doc's top heading level unless given; a higher heading starts one too) starts a slide that
// holds it and the blocks up to the next; blocks before the first make a title slide under the doc's title.
// One offline page: the stylesheet and a small key script inline, and a policy that runs only that script.

import crypto from 'node:crypto';
import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { isHeading, levelOf } from './block-walk.js';
import { outline } from './commands/outline.js';
import { wordCount } from './doc-stats.js';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';

/** More words than this on one slide run off a screen; the deck names such a slide in its notices. */
export const SLIDE_WORDS = 120;

const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page}}`;

// Arrow keys, space and Page Up/Down move, Home and End jump; the slide number is the URL hash.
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

/** The page's Content-Security-Policy: only the key script runs (by its hash), inline styles apply, nothing loads but the doc's own media. */
export const SLIDES_POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const heading = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);

/**
 * { slides, html, notices }: each slide { anchor, text, words, html } (the title slide's anchor null, its html the
 * blocks' markup alone), the page, and a line for each slide over SLIDE_WORDS. `render(blocks)` gives the markup;
 * `level` is the heading level that starts a slide; lang and dir come from meta as the standalone page reads them.
 */
export function deck(doc, { render, css = '', level } = {}) {
  const blocks = Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : [];
  const heads = blocks.flatMap((b, i) => (heading(b) ? [i] : []));
  const top = level ?? heads.reduce((min, i) => Math.min(min, levelOf(blocks[i])), Infinity);
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const outlined = outline(blocks);
  const ids = anchors(outlined);
  const named = new Map(outlined.map((h, k) => [h.path, { anchor: ids[k], text: h.text }]));
  const slide = (anchor, text, part) => ({ anchor, text, words: wordCount(toPlainText(part)), html: render(part) });
  const slides = starts.map((i, k) => {
    const n = named.get(`/blocks/${i}`);
    return slide(n?.anchor ?? `slide-${k + 1}`, n?.text ?? '', blocks.slice(i, starts[k + 1] ?? blocks.length));
  });
  const docTitle = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  if (before.length || docTitle) slides.unshift(slide(null, '', before));
  const notices = slides.flatMap((s, k) =>
    s.words > SLIDE_WORDS ? [`slide ${k + 1}${s.text ? ` "${shown(s.text)}"` : ''} holds ${s.words} words, over ${SLIDE_WORDS}; it is not cut, so it may run off the screen`] : [],
  );
  const title = docTitle || slides.find((s) => s.text)?.text || 'Portable Doc';
  const { lang = 'en', dir } = pageLang(doc);
  const body = slides.map((s) => {
    const head = s.anchor === null && docTitle ? `<h1>${esc(docTitle)}</h1>` : '';
    return `<section class="slide"><div class="bp-paper-surface">${head}${s.html}</div></section>`;
  });
  const html = `<!doctype html>
<html lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SLIDES_POLICY}">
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
  return { slides, html, notices };
}
