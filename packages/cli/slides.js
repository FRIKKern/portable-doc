// SPDX-License-Identifier: Apache-2.0
// A doc as a talk: `portable-doc render --format slides` and examples/slides both call deck(doc).
// Each heading at the slide level or higher (the doc's top heading level unless `level` is given)
// starts a slide holding it and the blocks after it, up to the next; blocks before the first make
// a title slide under the doc's title. One file: paper-surface.css and a small script inline, a
// Content-Security-Policy that runs only that script (by its hash), the slide number in the URL hash.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';

/** Words past which a slide likely runs off the screen; it is kept whole and named, never cut. */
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
@media print{.slide{display:flex!important;min-height:auto;break-after:page}.slide:last-of-type{break-after:auto}}`;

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

// As render --standalone's policy: only the deck's script runs (by its hash), inline styles apply,
// and the page loads nothing but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const wordsIn = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML
 * page. `level` (1 to 6) is the lowest heading level that starts a slide; `blocks` the renderer's custom
 * block renderers; `long` the slides over MAX_WORDS.
 */
export function deck(doc, { css = readCss(), level, blocks: renderers } = {}) {
  const blocks = blocksOf(doc);
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []));
  let top = level ?? 6;
  if (level == null) for (const i of heads) top = Math.min(top, levelOf(blocks[i]));
  const starts = heads.filter((i) => levelOf(blocks[i]) <= top);
  const anchors = headingAnchors(starts.map((i) => blocks[i]));
  const render = (list) => renderPortableDocument(list, renderers ? { blocks: renderers } : {});
  const slides = starts.map((i, k) => {
    const cut = blocks.slice(i, k + 1 < starts.length ? starts[k + 1] : blocks.length);
    const named = anchors.length === starts.length;
    return { anchor: (named && anchors[k].id) || `slide-${k + 1}`, text: named ? anchors[k].text.trim() : '', html: render(cut), words: wordsIn(cut) };
  });
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length);
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  if (before.length) slides.unshift({ anchor: null, text: own, html: render(before), words: wordsIn(before) });
  const title = own || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.anchor === null && own ? `<h1>${escapeHtml(own)}</h1>` : ''}${s.html}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${dir}"` : ''}>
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
  return { slides, html, long: slides.flatMap((s, i) => (s.words > MAX_WORDS ? [{ number: i + 1, text: s.text, words: s.words, limit: MAX_WORDS }] : [])) };
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
}
